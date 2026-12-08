-- §8.12 #2 (DB-T2), #17–20, #23–24. RLS for account rows and staff-only data.
begin;
set local search_path = public, extensions;
\set p103_suite 1
\set p103_rls_suite 1
\ir helpers/fixtures.sql
\ir helpers/rls.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('published', 'author', 'Published Novel');
  perform pg_temp.make_novel('second', 'author', 'Second Novel');
  perform pg_temp.make_chapter('chapter', 'published', 1);
end $$;

insert into public.author_requests (id, user_id, message)
values (pg_temp.id('request'), pg_temp.id('reader'), 'Request to become an author');
insert into public.novel_revisions (id, novel_id, proposed_by, title)
values (pg_temp.id('novel-revision'), pg_temp.id('published'), pg_temp.id('author'), 'Revised');
insert into public.chapter_revisions (id, chapter_id, proposed_by, title, content)
values (pg_temp.id('chapter-revision'), pg_temp.id('chapter'), pg_temp.id('author'), 'Revised', 'Revised body');
insert into public.chapter_translations (id, chapter_id, source_hash, total_paragraphs, status, paragraphs)
select pg_temp.id('translation'), id, content_hash, 1, 'done', '{"0":"Sample"}'
from public.chapters where id = pg_temp.id('chapter');
insert into public.translation_feedback (id, translation_id, user_id, paragraph_index, message)
values (pg_temp.id('feedback'), pg_temp.id('translation'), pg_temp.id('reader'), 0, 'Sample feedback');
insert into public.novel_daily_stats (novel_id, day, views) values (pg_temp.id('published'), current_date, 3);
insert into public.reading_progress (user_id, novel_id, chapter_id, client_ts)
values (pg_temp.id('reader'), pg_temp.id('published'), pg_temp.id('chapter'), now());
insert into public.bookmarks (id, user_id, novel_id, chapter_id, paragraph_index, excerpt)
values (pg_temp.id('bookmark'), pg_temp.id('reader'), pg_temp.id('published'), pg_temp.id('chapter'), 0, 'Sample');
insert into public.favorites (user_id, novel_id)
values (pg_temp.id('reader'), pg_temp.id('published')), (pg_temp.id('moderator'), pg_temp.id('published'));
update public.profiles set public_favorites = true where id = pg_temp.id('moderator');
insert into public.novel_ratings (id, user_id, novel_id, score, moderation_status)
values (pg_temp.id('public-rating'), pg_temp.id('reader'), pg_temp.id('published'), 5, 'approved'),
       (pg_temp.id('pending-rating'), pg_temp.id('reader'), pg_temp.id('second'), 4, 'pending');
insert into public.comments (id, novel_id, user_id, body)
values (pg_temp.id('comment'), pg_temp.id('published'), pg_temp.id('author'), 'Sample');
insert into public.comment_reactions (comment_id, user_id, reaction)
values (pg_temp.id('comment'), pg_temp.id('reader'), 'like');
insert into public.notifications (user_id, type, data)
values (pg_temp.id('reader'), 'warning', '{"fixture":"p103"}');
insert into public.reports (id, reporter_id, target_type, target_id, reason, weight)
values (pg_temp.id('report'), pg_temp.id('reader'), 'novel', pg_temp.id('published'), 'spam', 0);
insert into public.moderation_queue (id, target_type, target_id, source)
values (pg_temp.id('queue'), 'novel', pg_temp.id('published'), 'report');
insert into public.takedown_requests (id, claimant_name, claimant_email, target_url, description, sworn)
values (pg_temp.id('takedown'), 'Sample claimant', 'p103-claimant@example.test', 'https://example.test/novel', 'Sample', true);
insert into public.ai_usage (feature, provider, model, status)
values ('translate', 'gemini', 'p103-model', 'ok');
insert into public.ai_usage_daily (day, feature, provider, model, calls)
values (current_date, 'translate', 'gemini', 'p103-model', 1);

with cases(table_name, sample, predicate, visible_to, guest_has_select) as (values
  ('user_settings', 'reader settings', format('user_id = %L', pg_temp.id('reader')), 'reader,reader/aal2', false),
  ('user_roles', 'author badge', format('user_id = %L and role = ''author''', pg_temp.id('author')), '*', true),
  ('user_roles', 'moderator role', format('user_id = %L and role = ''moderator''', pg_temp.id('moderator')), 'moderator/aal1,moderator/aal2,admin/aal2', true),
  ('author_requests', 'reader request', format('id = %L', pg_temp.id('request')), 'reader,reader/aal2,moderator/aal2,admin/aal2', false),
  ('novel_revisions', 'author proposal', format('id = %L', pg_temp.id('novel-revision')), 'author,moderator/aal2,admin/aal2', false),
  ('chapter_revisions', 'author proposal', format('id = %L', pg_temp.id('chapter-revision')), 'author,moderator/aal2,admin/aal2', false),
  ('translation_feedback', 'reader to author', format('id = %L', pg_temp.id('feedback')), 'reader,reader/aal2,author,moderator/aal2,admin/aal2', false),
  ('novel_daily_stats', 'author stats', format('novel_id = %L', pg_temp.id('published')), 'author,moderator/aal2,admin/aal2', false),
  ('reading_progress', 'reader progress', format('user_id = %L', pg_temp.id('reader')), 'reader,reader/aal2', false),
  ('bookmarks', 'reader bookmark', format('id = %L', pg_temp.id('bookmark')), 'reader,reader/aal2', false),
  ('favorites', 'reader private favorite', format('user_id = %L', pg_temp.id('reader')), 'reader,reader/aal2', true),
  ('favorites', 'moderator public favorite', format('user_id = %L', pg_temp.id('moderator')), '*', true),
  ('novel_ratings', 'approved rating', format('id = %L', pg_temp.id('public-rating')), '*', true),
  ('novel_ratings', 'pending rating', format('id = %L', pg_temp.id('pending-rating')), 'reader,reader/aal2', true),
  ('comment_reactions', 'reader reaction', format('user_id = %L', pg_temp.id('reader')), 'reader,reader/aal2', true),
  ('notifications', 'reader notification', 'data->>''fixture'' = ''p103''', 'reader,reader/aal2', false),
  ('reports', 'reader report', format('id = %L', pg_temp.id('report')), 'reader,reader/aal2,moderator/aal2,admin/aal2', false),
  ('moderation_queue', 'staff queue', format('id = %L', pg_temp.id('queue')), 'moderator/aal2,admin/aal2', false),
  ('takedown_requests', 'staff takedown', format('id = %L', pg_temp.id('takedown')), 'moderator/aal2,admin/aal2', false),
  ('ai_usage', 'staff AI usage', 'model = ''p103-model''', 'moderator/aal2,admin/aal2', false),
  ('ai_usage_daily', 'staff aggregate', 'model = ''p103-model''', 'moderator/aal2,admin/aal2', false)
)
select result from cases
cross join lateral pg_temp.check_visibility(table_name::name, sample, predicate, visible_to, guest_has_select) result;

select * from finish();
rollback;
