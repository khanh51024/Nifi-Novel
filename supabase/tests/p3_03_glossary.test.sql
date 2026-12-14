begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

select ok(has_function_privilege('service_role', 'api.import_terms(uuid,uuid,jsonb,boolean)', 'EXECUTE'),
  'service_role can import terms');
select ok(not has_function_privilege('anon', 'api.import_terms(uuid,uuid,jsonb,boolean)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'api.import_terms(uuid,uuid,jsonb,boolean)', 'EXECUTE'),
  'browser roles cannot execute batch imports');

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_user('author2', 'author');
  perform pg_temp.make_novel('p303', 'author', 'P3 glossary');
  perform pg_temp.make_chapter('p303-chapter', 'p303', 1, 'approved', E'One\r\n \t\r\nTwo');
  -- Exercise a legacy English novel that has never had a glossary.
  delete from public.glossaries where novel_id = pg_temp.id('p303');
  insert into public.chapter_translations (id, chapter_id, source_hash, status, paragraphs, total_paragraphs, is_canonical)
    select pg_temp.id('p303-translation'), id, content_hash, 'done', '{"0":"Một","1":"Hai"}', 2, true
    from public.chapters where id = pg_temp.id('p303-chapter');
end $$;

select pg_temp.rpc_is(
  $$select (api.get_novel_glossary(pg_temp.id('author'), 'p103-p303', false)->'glossaryId')::text$$,
  'null', 'lookup reports that the legacy novel has no glossary');
select pg_temp.rpc_throws(
  $$select api.propose_term(pg_temp.id('reader'), pg_temp.id('p303'), 'Hero', 'Anh hùng', 'person', null, null, '{}', 50, false)$$,
  'PT403', 'a reader cannot bootstrap a glossary');
select pg_temp.rpc_is(
  $$select api.propose_term(pg_temp.id('author'), pg_temp.id('p303'), 'Hero', 'Anh hùng', 'person', null, null, '{"Heroine"}', 70, false)->>'status'$$,
  'approved', 'the owner bootstraps the glossary and approves the first term');

create function pg_temp.p303_glossary() returns uuid language sql as $$
  select id from public.glossaries where novel_id = pg_temp.id('p303')
$$;
grant execute on function pg_temp.p303_glossary() to service_role;
select is((select version from public.glossaries where id = pg_temp.p303_glossary()), 2,
  'first approved term bumps the version');
select pg_temp.rpc_is(
  $$select api.propose_term(pg_temp.id('reader'), pg_temp.p303_glossary(), 'Hero', 'Hào kiệt', 'person', null, null, '{}', 50, false)->>'status'$$,
  'proposed', 'a reader can propose a term');
select is((select version from public.glossaries where id = pg_temp.p303_glossary()), 2,
  'a proposal does not bump the version');

select pg_temp.rpc_is(
  $$select jsonb_array_length(api.list_novel_terms(null, pg_temp.p303_glossary(), null, null, null, 21, false))::text$$,
  '1', 'guest sees only approved terms');
select pg_temp.rpc_is(
  $$select jsonb_array_length(api.list_novel_terms(pg_temp.id('author'), pg_temp.p303_glossary(), null, null, null, 21, false))::text$$,
  '2', 'owner sees all term statuses');
select pg_temp.rpc_throws(
  $$select api.delete_term(pg_temp.id('author2'), (select id from public.glossary_terms where target_term = 'Hào kiệt'), false)$$,
  'PT403', 'another member cannot delete the proposal');
select pg_temp.rpc_lives(
  $$select api.decide_term(pg_temp.id('author'), (select id from public.glossary_terms where target_term = 'Hào kiệt'), true, 'Đã duyệt', false)$$,
  'owner can approve a proposed replacement');
select is((select version from public.glossaries where id = pg_temp.p303_glossary()), 3,
  'replacing an approved term bumps the version once');
select is((select status::text from public.glossary_terms where target_term = 'Anh hùng'), 'superseded',
  'approving a replacement supersedes the prior term');

select pg_temp.rpc_throws(
  $$select api.import_terms(pg_temp.id('reader'), pg_temp.p303_glossary(), '[{"sourceTerm":"Test","targetTerm":"Dịch"}]', false)$$,
  'PT403', 'a regular member cannot import');
select pg_temp.rpc_is($$
  select (api.import_terms(pg_temp.id('author'), pg_temp.p303_glossary(),
    '[{"line":2,"sourceTerm":"hero","targetTerm":"Giữ bản biên tập"},
      {"line":3,"sourceTerm":"Place","targetTerm":"Thành","termType":"place"},
      {"line":4,"sourceTerm":"=cmd","targetTerm":"Chặn"}]', false) #>> '{errors,0,line}')
$$, '4', 'batch skips the approved duplicate, inserts a valid row and reports an unsafe cell');
select is((select target_term from public.glossary_terms where source_term = 'Hero' and status = 'approved'), 'Hào kiệt',
  'CSV duplicate keeps the approved target');
select is((select version from public.glossaries where id = pg_temp.p303_glossary()), 4,
  'only the approved CSV insert bumps the version');

select pg_temp.rpc_throws(
  $$select api.create_translation_feedback(pg_temp.id('reader'), pg_temp.id('p303-translation'), 2, 'Sai đoạn', null)$$,
  'PT400', 'feedback index must be strictly smaller than the paragraph count');
select pg_temp.rpc_lives(
  $$select api.create_translation_feedback(pg_temp.id('reader'), pg_temp.id('p303-translation'), 1, 'Sai từ', 'retry-key')$$,
  'member can report a valid paragraph');
select pg_temp.rpc_is($$
  select (api.create_translation_feedback(pg_temp.id('reader'), pg_temp.id('p303-translation'), 1, 'Sai từ', 'retry-key') =
    (select id from public.translation_feedback where translation_id = pg_temp.id('p303-translation')))::text
$$, 'true', 'idempotent retry reuses the existing report');
select pg_temp.rpc_throws(
  $$select api.list_translation_feedback(pg_temp.id('reader'), pg_temp.id('p303'), 'open', null, null, 21, false)$$,
  'PT403', 'member cannot read studio feedback');
select pg_temp.rpc_is(
  $$select (api.list_translation_feedback(pg_temp.id('author'), pg_temp.id('p303'), 'open', null, null, 21, false) #>> '{0,sourceParagraph}')$$,
  'Two', 'feedback includes the indexed source paragraph');
select pg_temp.rpc_is(
  $$select (api.list_translation_feedback(pg_temp.id('author'), pg_temp.id('p303'), 'open', null, null, 21, false) #>> '{0,translatedParagraph}')$$,
  'Hai', 'feedback includes the indexed translated paragraph');
select pg_temp.rpc_lives($$
  select api.create_translation_feedback(pg_temp.id('reader'), pg_temp.id('p303-translation'), 1, 'Báo lỗi thêm', null)
    from generate_series(2, 20)
$$, 'the first twenty feedback requests are accepted');
select pg_temp.rpc_throws(
  $$select api.create_translation_feedback(pg_temp.id('reader'), pg_temp.id('p303-translation'), 1, 'Quá hạn mức', null)$$,
  'PT429', 'the twenty-first feedback request is rejected');

insert into private.banned_terms (term, match_type, severity) values ('p303blocked', 'word', 'block');
select pg_temp.rpc_throws(
  $$select api.edit_translation_paragraph(pg_temp.id('author'), pg_temp.id('p303-translation'), 1, 'p303blocked', false, false)$$,
  'PT422', 'the write RPC independently blocks a forbidden edit');
select pg_temp.rpc_is(
  $$select api.edit_translation_paragraph(pg_temp.id('author'), pg_temp.id('p303-translation'), 1, 'Hai đoạn', false, false)::text$$,
  pg_temp.id('p303-chapter')::text, 'editing returns the exact chapter to invalidate');
select is((select count(*) from public.translation_feedback where status = 'resolved' and translation_id = pg_temp.id('p303-translation')),
  20::bigint, 'manual editing closes the related open reports');

select pg_temp.rpc_is(
  $$select api.propose_term(pg_temp.id('moderator'), pg_temp.p303_glossary(), 'MFA', 'Xác thực', 'other', null, null, '{}', 50, false)->>'status'$$,
  'proposed', 'staff without aal2 can only propose on another owner''s public novel');
create function pg_temp.p303_staff_term() returns uuid language sql as $$
  select id from public.glossary_terms where glossary_id = pg_temp.p303_glossary() and source_term = 'MFA'
$$;
grant execute on function pg_temp.p303_staff_term() to service_role;

select pg_temp.rpc_throws(
  $$select api.decide_term(pg_temp.id('moderator'), pg_temp.p303_staff_term(), true, null, false)$$,
  'PT403', 'staff without aal2 cannot approve a proposal on another owner''s novel');
select pg_temp.rpc_lives(
  $$select api.decide_term(pg_temp.id('moderator'), pg_temp.p303_staff_term(), true, null, true)$$,
  'staff with aal2 can approve a proposal');
select pg_temp.rpc_throws(
  $$select api.delete_term(pg_temp.id('moderator'), pg_temp.p303_staff_term(), false)$$,
  'PT403', 'staff without aal2 cannot delete an approved term on another owner''s novel');
select pg_temp.rpc_lives(
  $$select api.delete_term(pg_temp.id('moderator'), pg_temp.p303_staff_term(), true)$$,
  'staff with aal2 can delete an approved term');
select pg_temp.rpc_throws(
  $$select api.import_terms(pg_temp.id('moderator'), pg_temp.p303_glossary(), '[{"sourceTerm":"MFA","targetTerm":"Xác thực"}]', false)$$,
  'PT403', 'staff without aal2 cannot import terms on another owner''s novel');
select pg_temp.rpc_is(
  $$select api.import_terms(pg_temp.id('moderator'), pg_temp.p303_glossary(), '[{"sourceTerm":"MFA","targetTerm":"Xác thực"}]', true)->>'inserted'$$,
  '1', 'staff with aal2 can import terms');

select pg_temp.rpc_throws(
  $$select api.list_translation_feedback(pg_temp.id('moderator'), pg_temp.id('p303'), null, null, null, 21, false)$$,
  'PT403', 'staff without aal2 cannot list feedback on another owner''s novel');
select pg_temp.rpc_lives(
  $$select api.list_translation_feedback(pg_temp.id('moderator'), pg_temp.id('p303'), null, null, null, 21, true)$$,
  'staff with aal2 can list feedback');
select pg_temp.rpc_lives(
  $$select api.create_translation_feedback(pg_temp.id('author2'), pg_temp.id('p303-translation'), 0, 'Sai bản dịch', null)$$,
  'there is an open report for the staff decision');
create function pg_temp.p303_open_feedback() returns uuid language sql as $$
  select id from public.translation_feedback
    where translation_id = pg_temp.id('p303-translation') and status = 'open'
$$;
grant execute on function pg_temp.p303_open_feedback() to service_role;
select pg_temp.rpc_throws(
  $$select api.resolve_translation_feedback(pg_temp.id('moderator'), pg_temp.p303_open_feedback(), 'dismissed', false)$$,
  'PT403', 'staff without aal2 cannot dismiss feedback on another owner''s novel');
select pg_temp.rpc_lives(
  $$select api.resolve_translation_feedback(pg_temp.id('moderator'), pg_temp.p303_open_feedback(), 'dismissed', true)$$,
  'staff with aal2 can dismiss feedback');
select pg_temp.rpc_throws(
  $$select api.check_translation_edit(pg_temp.id('moderator'), pg_temp.id('p303-translation'), 0, false)$$,
  'PT403', 'staff without aal2 cannot pass the edit preflight');
select pg_temp.rpc_throws(
  $$select api.edit_translation_paragraph(pg_temp.id('moderator'), pg_temp.id('p303-translation'), 0, 'Mới', false, false)$$,
  'PT403', 'the edit RPC independently requires aal2 for staff');
select pg_temp.rpc_lives(
  $$select api.edit_translation_paragraph(pg_temp.id('moderator'), pg_temp.id('p303-translation'), 0, 'Mới', false, true)$$,
  'staff with aal2 can edit a translation');

update public.novels set moderation_status = 'draft' where id = pg_temp.id('p303');
select pg_temp.rpc_throws(
  $$select api.get_novel_glossary(pg_temp.id('moderator'), 'p103-p303', false)$$,
  'PT404', 'staff without aal2 cannot look up an unpublished novel by slug');
select pg_temp.rpc_is(
  $$select api.get_novel_glossary(pg_temp.id('moderator'), 'p103-p303', true)->>'glossaryId'$$,
  pg_temp.p303_glossary()::text, 'staff with aal2 can look up an unpublished novel by slug');
select pg_temp.rpc_throws(
  $$select api.list_novel_terms(pg_temp.id('moderator'), pg_temp.p303_glossary(), null, null, null, 21, false)$$,
  'PT404', 'staff without aal2 cannot list terms for an unpublished novel');
select pg_temp.rpc_lives(
  $$select api.list_novel_terms(pg_temp.id('moderator'), pg_temp.p303_glossary(), null, null, null, 21, true)$$,
  'staff with aal2 can list terms for an unpublished novel');

select * from finish();
rollback;
