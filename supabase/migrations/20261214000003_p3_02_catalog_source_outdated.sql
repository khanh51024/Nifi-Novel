-- The catalog RPC runs with reader permissions. Only the comparison needs access to the hashes.
create function private.translation_source_outdated(p_translation uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select t.source_hash <> c.content_hash
  from public.chapter_translations t join public.chapters c on c.id = t.chapter_id
  where t.id = p_translation and t.status <> 'superseded'
    and c.moderation_status = 'approved' and c.deleted_at is null
    and (private.novel_visible(c.novel_id) or (private.novel_public(c.novel_id)
      and ((select private.is_staff_session()) or current_setting('role', true) = 'service_role')))
$$;

revoke all on function private.translation_source_outdated(uuid) from public;
grant execute on function private.translation_source_outdated(uuid) to anon, authenticated, service_role;

create or replace function public.get_chapter_with_nav(p_slug text, p_number int)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'novel', jsonb_build_object('id', n.id, 'slug', n.slug, 'title', n.title,
      'coverPath', n.cover_path, 'sourceLang', n.source_lang, 'isMature', n.is_mature),
    'chapter', jsonb_build_object('id', c.id, 'novelId', c.novel_id, 'number', c.number,
      'label', c.label, 'volume', c.volume, 'title', c.title, 'content', c.content,
      'charCount', c.char_count, 'moderationStatus', c.moderation_status, 'publishedAt', c.published_at),
    'translation', (
      select jsonb_build_object('id', t.id, 'title', t.title, 'paragraphs', t.paragraphs,
        'totalParagraphs', t.total_paragraphs, 'status', t.status, 'provider', t.provider,
        'glossaryFingerprint', t.glossary_fingerprint,
        'isSourceOutdated', private.translation_source_outdated(t.id))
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
