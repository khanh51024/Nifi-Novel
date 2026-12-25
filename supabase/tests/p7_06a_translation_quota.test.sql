begin;
set local search_path = public, extensions;
set local timezone = 'UTC';
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('p706a', 'author', 'Translation quota');
  perform pg_temp.make_chapter('p706a-shared', 'p706a', 1);
  perform pg_temp.make_chapter('p706a-private', 'p706a', 2);
end $$;

create function pg_temp.translation_quota(actor text) returns jsonb language sql as $$
  select pg_temp.rpc(format('select api.get_translation_quota(%L)', pg_temp.id(actor)))::jsonb
$$;

-- The reader has no translation usage today, even with old usage and another AI feature.
insert into private.ai_quota_daily (user_id, feature, day, used) values
  (pg_temp.id('reader'), 'translate', private.vn_today() - 1, 500),
  (pg_temp.id('reader'), 'moderation', private.vn_today(), 300);
insert into private.private_translation_daily (user_id, day, chapters)
values (pg_temp.id('reader'), private.vn_today() - 1, 2);

select is(pg_temp.translation_quota('reader'), jsonb_build_object(
  'charsUsed', 0, 'charsLimit', 300000, 'privateChaptersUsed', 0, 'privateChaptersLimit', 20,
  'privateTranslationEnabled', true,
  'resetsAt', ((now() at time zone 'Asia/Ho_Chi_Minh')::date + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh'
), 'returns only the reader quotas and the next midnight in Vietnam');
select is(pg_temp.translation_quota('author')->>'charsLimit', '3000000', 'author has the higher character limit');

select pg_temp.rpc_is($$
  select api.start_translation(pg_temp.id('reader'), pg_temp.id('p706a-shared'), 1, false)->>'status'
$$, 'started', 'starts a shared translation');
select is(pg_temp.translation_quota('reader') - array['charsLimit', 'privateChaptersLimit', 'privateTranslationEnabled', 'resetsAt'],
  jsonb_build_object('charsUsed', (select char_count from public.chapters where id = pg_temp.id('p706a-shared')),
    'privateChaptersUsed', 0), 'shared translation consumes only characters');

select pg_temp.rpc_lives($$
  select api.put_translation_profile(pg_temp.id('reader'), pg_temp.id('p706a'), false,
    0, 'Văn phong cổ', true, false, '[]')
$$, 'enables the reader profile');
select is(pg_temp.rpc(format('select api.start_private_translation(%L, %L, 1, false, %L, null, false, %L)->>''status''',
  pg_temp.id('reader'), id, content_hash, title)), 'started', 'starts a private translation')
from public.chapters where id = pg_temp.id('p706a-private');
select is(pg_temp.translation_quota('reader') - array['charsLimit', 'privateChaptersLimit', 'privateTranslationEnabled', 'resetsAt'],
  jsonb_build_object('charsUsed', (select sum(char_count) from public.chapters
    where id in (pg_temp.id('p706a-shared'), pg_temp.id('p706a-private'))), 'privateChaptersUsed', 1),
  'private translation consumes characters and one private chapter');
select is(pg_temp.translation_quota('author')->>'charsUsed', '0', 'usage is scoped to the actor');

update public.app_config set value = 'false' where key = 'feature.private_translation';
update public.app_config set value = '7' where key = 'private_translation.max_chapters_per_day';
select is(pg_temp.translation_quota('reader')->>'privateTranslationEnabled', 'false', 'quota remains readable with private translation disabled');
select is(pg_temp.translation_quota('reader')->>'privateChaptersLimit', '7', 'reads the configured private chapter limit');

delete from public.app_config where key in ('quota.translate_chars.reader', 'private_translation.max_chapters_per_day');
select is(pg_temp.translation_quota('reader')->>'charsLimit', '300000', 'uses the character limit fallback');
select is(pg_temp.translation_quota('reader')->>'privateChaptersLimit', '20', 'uses the private chapter limit fallback');

select pg_temp.rpc_throws($$select api.get_translation_quota(pg_temp.id('banned'))$$, 'PT403', 'rejects a banned actor');
select pg_temp.rpc_throws($$select api.get_translation_quota(null)$$, 'PT401', 'requires an actor');

insert into public.app_config (key, value, is_public) values ('rate.translation_quota_read_per_minute', '1', false)
on conflict (key) do update set value = excluded.value;
select pg_temp.rpc_lives($$select api.get_translation_quota(pg_temp.id('moderator'))$$, 'allows a first quota read');
select pg_temp.rpc_throws($$select api.get_translation_quota(pg_temp.id('moderator'))$$, 'PT429', 'rate limits further reads by the same actor');

select * from finish();
rollback;
