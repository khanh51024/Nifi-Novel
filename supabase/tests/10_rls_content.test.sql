-- §8.12 #17–19, #25, #36 (R10), #45 (W3). RLS for stories and public content.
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
  perform pg_temp.make_novel('related', 'author', 'Related Novel');
  perform pg_temp.make_novel('draft', 'author', 'Draft Novel', 'draft');
  perform pg_temp.make_novel('mature', 'author', 'Mature Novel');
  perform pg_temp.make_chapter('public-chapter', 'published', 1);
  perform pg_temp.make_chapter('draft-chapter', 'published', 2, 'draft');
  perform pg_temp.make_chapter('private-chapter', 'draft', 1);
  update public.novels set is_mature = true where id = pg_temp.id('mature');
  update public.user_settings set show_mature = true where user_id = pg_temp.id('reader');
end $$;

insert into public.genres (slug, name, is_active)
values ('p103-active', 'Active', true), ('p103-inactive', 'Inactive', false);
insert into public.novel_genres (novel_id, genre_id)
select pg_temp.id(novel), id from public.genres cross join (values ('published'), ('draft')) v(novel)
where slug = 'p103-active';
insert into public.novel_slug_history (old_slug, novel_id)
values ('p103-former-published', pg_temp.id('published')), ('p103-former-draft', pg_temp.id('draft'));
insert into public.novel_similar (novel_id, similar_id, score)
values (pg_temp.id('published'), pg_temp.id('related'), 0.9),
       (pg_temp.id('published'), pg_temp.id('draft'), 0.8);
insert into public.chapter_translations (id, chapter_id, source_hash, total_paragraphs, status, paragraphs)
select pg_temp.id(v.label), c.id, c.content_hash, 1, v.status::public.translation_status, '{"0":"Sample"}'
from (values ('translation', 'public-chapter', 'done'), ('superseded', 'public-chapter', 'superseded'),
             ('private-translation', 'private-chapter', 'done')) v(label, chapter, status)
join public.chapters c on c.id = pg_temp.id(v.chapter);
insert into public.glossary_terms (id, glossary_id, source_term, target_term, status)
select pg_temp.id(v.label), g.id, v.label, 'Sample', v.status::public.term_status
from (values ('public-term', 'published', 'approved'), ('draft-term', 'draft', 'approved'),
             ('proposed-term', 'published', 'proposed')) v(label, novel, status)
join public.glossaries g on g.novel_id = pg_temp.id(v.novel);
insert into public.comments (id, novel_id, chapter_id, user_id, body, moderation_status)
values (pg_temp.id('public-comment'), pg_temp.id('published'), pg_temp.id('public-chapter'), pg_temp.id('reader'), 'Public', 'approved'),
       (pg_temp.id('pending-comment'), pg_temp.id('published'), pg_temp.id('public-chapter'), pg_temp.id('reader'), 'Pending', 'pending'),
       (pg_temp.id('draft-comment'), pg_temp.id('published'), pg_temp.id('draft-chapter'), pg_temp.id('reader'), 'Draft chapter', 'approved');
insert into public.stickers (pack, name, storage_path, is_active)
values ('p103', 'Active', 'p103/active.webp', true), ('p103', 'Inactive', 'p103/inactive.webp', false);
insert into public.announcements (id, title, starts_at, ends_at)
values (pg_temp.id('active-banner'), 'Active', now() - interval '1 hour', now() + interval '1 hour'),
       (pg_temp.id('expired-banner'), 'Expired', now() - interval '2 hours', now() - interval '1 hour'),
       (pg_temp.id('future-banner'), 'Future', now() + interval '1 hour', null);
insert into public.app_config (key, value, is_public)
values ('p103.public', 'true', true), ('p103.private', 'true', false);

with cases(table_name, sample, predicate, visible_to) as (values
  ('profiles', 'public profile', format('id = %L', pg_temp.id('author')), '*'),
  ('genres', 'active', 'slug = ''p103-active''', '*'),
  ('genres', 'inactive', 'slug = ''p103-inactive''', ''),
  ('novels', 'published', format('id = %L', pg_temp.id('published')), '*'),
  ('novels', 'draft', format('id = %L', pg_temp.id('draft')), 'author,moderator/aal2,admin/aal2'),
  ('novels', '18+', format('id = %L', pg_temp.id('mature')), 'reader,reader/aal2,author,moderator/aal2,admin/aal2'),
  ('novel_genres', 'published novel', format('novel_id = %L', pg_temp.id('published')), '*'),
  ('novel_genres', 'draft novel', format('novel_id = %L', pg_temp.id('draft')), 'author'),
  ('novel_stats', 'published novel', format('novel_id = %L', pg_temp.id('published')), '*'),
  ('novel_stats', 'draft novel', format('novel_id = %L', pg_temp.id('draft')), 'author'),
  ('novel_slug_history', 'published novel', 'old_slug = ''p103-former-published''', '*'),
  ('novel_slug_history', 'draft novel', 'old_slug = ''p103-former-draft''', ''),
  ('novel_similar', 'visible pair', format('novel_id = %L and similar_id = %L', pg_temp.id('published'), pg_temp.id('related')), '*'),
  ('novel_similar', 'draft suggestion', format('novel_id = %L and similar_id = %L', pg_temp.id('published'), pg_temp.id('draft')), ''),
  ('chapters', 'public chapter', format('id = %L', pg_temp.id('public-chapter')), '*'),
  ('chapters', 'draft chapter', format('id = %L', pg_temp.id('draft-chapter')), 'author,moderator/aal2,admin/aal2'),
  ('chapters', 'chapter in draft novel', format('id = %L', pg_temp.id('private-chapter')), 'author,moderator/aal2,admin/aal2'),
  ('chapter_translations', 'public translation', format('id = %L', pg_temp.id('translation')), '*'),
  ('chapter_translations', 'superseded', format('id = %L', pg_temp.id('superseded')), 'moderator/aal2,admin/aal2'),
  ('chapter_translations', 'draft novel', format('id = %L', pg_temp.id('private-translation')), 'moderator/aal2,admin/aal2'),
  ('glossaries', 'public novel', format('novel_id = %L', pg_temp.id('published')), '*'),
  ('glossaries', 'draft novel', format('novel_id = %L', pg_temp.id('draft')), 'author'),
  ('glossary_terms', 'approved', format('id = %L', pg_temp.id('public-term')), '*'),
  ('glossary_terms', 'draft novel', format('id = %L', pg_temp.id('draft-term')), 'author,moderator/aal2,admin/aal2'),
  ('glossary_terms', 'proposed', format('id = %L', pg_temp.id('proposed-term')), 'author,moderator/aal2,admin/aal2'),
  ('comments', 'public', format('id = %L', pg_temp.id('public-comment')), '*'),
  ('comments', 'pending', format('id = %L', pg_temp.id('pending-comment')), 'reader,reader/aal2,moderator/aal2,admin/aal2'),
  ('comments', 'approved on draft chapter', format('id = %L', pg_temp.id('draft-comment')), 'reader,reader/aal2,moderator/aal2,admin/aal2'),
  ('stickers', 'active', 'pack = ''p103'' and name = ''Active''', '*'),
  ('stickers', 'inactive', 'pack = ''p103'' and name = ''Inactive''', ''),
  ('announcements', 'active', format('id = %L', pg_temp.id('active-banner')), '*'),
  ('announcements', 'expired', format('id = %L', pg_temp.id('expired-banner')), ''),
  ('announcements', 'future', format('id = %L', pg_temp.id('future-banner')), ''),
  ('app_config', 'public', 'key = ''p103.public''', '*'),
  ('app_config', 'internal', 'key = ''p103.private''', '')
)
select result from cases
cross join lateral pg_temp.check_visibility(table_name::name, sample, predicate, visible_to) result;

select * from finish();
rollback;
