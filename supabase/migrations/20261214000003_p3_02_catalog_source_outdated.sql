-- Compare source and glossary freshness with the same visibility rules as api.translation_is_stale.
create function api.translation_freshness(p_translation uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'isStale', t.source_hash <> c.content_hash
      or t.glossary_fingerprint <> private.glossary_fingerprint(c.novel_id),
    'isSourceOutdated', t.source_hash <> c.content_hash)
  from public.chapter_translations t join public.chapters c on c.id = t.chapter_id
  where t.id = p_translation
    and t.status <> 'superseded'
    and c.moderation_status = 'approved' and c.deleted_at is null
    and private.novel_public(c.novel_id)
$$;

revoke all on function api.translation_freshness(uuid) from public, anon, authenticated;
grant execute on function api.translation_freshness(uuid) to service_role;
