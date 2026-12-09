create function api.check_public_rate_limit(p_bucket text, p_key_hash text, p_limit int, p_window int)
returns boolean language plpgsql security definer set search_path = '' as
$$
begin
  if p_bucket is null or p_bucket !~ '^[a-z][a-z0-9_-]{0,39}$'
    or p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
    or p_limit is null or p_limit < 1 or p_window is null or p_window < 1 then
    raise sqlstate 'PT400' using message = 'Invalid public rate limit arguments';
  end if;
  return private.check_rate_limit('public:' || p_bucket || ':' || p_key_hash, p_limit, p_window);
end
$$;

revoke all on function api.check_public_rate_limit(text, text, int, int) from public, anon, authenticated;
grant execute on function api.check_public_rate_limit(text, text, int, int) to service_role;

-- RLS hides the novel row. Only disclose removal for a previously public, non-mature slug.
create function private.is_public_novel_gone(p_slug text)
returns boolean language sql stable security definer set search_path = '' as
$$
  select exists (
    select 1 from public.novels n
    where p_slug ~ '^[a-z0-9-]{1,120}$'
      and (n.slug = p_slug or n.id = (
        select h.novel_id from public.novel_slug_history h where h.old_slug = p_slug))
      and n.published_at is not null
      and not n.is_mature
      and (n.deleted_at is not null or n.author_hidden or n.moderation_status <> 'approved')
  )
$$;

create function public.is_public_novel_gone(p_slug text)
returns boolean language sql stable security invoker set search_path = '' as
$$ select private.is_public_novel_gone(p_slug) $$;

revoke all on function private.is_public_novel_gone(text), public.is_public_novel_gone(text)
  from public, anon, authenticated;
grant execute on function private.is_public_novel_gone(text), public.is_public_novel_gone(text)
  to anon, authenticated, service_role;

-- Compare the internal hashes without granting readers access to their columns.
create function private.public_translation_is_stale(p_translation uuid)
returns boolean language sql stable security definer set search_path = '' as
$$
  select t.source_hash <> c.content_hash
      or t.glossary_fingerprint <> private.glossary_fingerprint(c.novel_id)
  from public.chapter_translations t join public.chapters c on c.id = t.chapter_id
  where t.id = p_translation
    and t.status <> 'superseded'
    and c.moderation_status = 'approved' and c.deleted_at is null
    and private.novel_visible(c.novel_id)
$$;

revoke all on function private.public_translation_is_stale(uuid) from public, anon, authenticated;
grant execute on function private.public_translation_is_stale(uuid) to anon, authenticated, service_role;

create or replace function public.get_chapter_with_nav(p_slug text, p_number int)
returns jsonb language sql stable security invoker set search_path = '' as
$$
  select jsonb_build_object(
    'novel', jsonb_build_object('id', n.id, 'slug', n.slug, 'title', n.title,
      'coverPath', n.cover_path, 'sourceLang', n.source_lang, 'isMature', n.is_mature),
    'chapter', jsonb_build_object('id', c.id, 'novelId', c.novel_id, 'number', c.number,
      'label', c.label, 'volume', c.volume, 'title', c.title, 'content', c.content,
      'charCount', c.char_count, 'moderationStatus', c.moderation_status, 'publishedAt', c.published_at),
    'translation', (
      select jsonb_build_object('id', t.id, 'title', t.title, 'paragraphs', t.paragraphs,
        'totalParagraphs', t.total_paragraphs, 'status', t.status, 'provider', t.provider,
        'glossaryFingerprint', t.glossary_fingerprint, 'isStale', private.public_translation_is_stale(t.id))
      from public.chapter_translations t
      where t.chapter_id = c.id and t.status <> 'superseded'
      order by t.is_canonical desc, t.created_at desc, t.id limit 1
    ),
    'prev', (select max(p.number) from public.chapters p where p.novel_id = c.novel_id
      and p.number < c.number and p.moderation_status = 'approved' and p.deleted_at is null),
    'next', (select min(x.number) from public.chapters x where x.novel_id = c.novel_id
      and x.number > c.number and x.moderation_status = 'approved' and x.deleted_at is null)
  )
  from public.novels n join public.chapters c on c.novel_id = n.id
  where n.slug = p_slug and c.number = p_number
    and n.moderation_status = 'approved' and n.deleted_at is null and not n.author_hidden
    and c.moderation_status = 'approved' and c.deleted_at is null
$$;
