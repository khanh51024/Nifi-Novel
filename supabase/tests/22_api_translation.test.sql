-- §8.12 #6–9 (DB-T1), #23, #32 (R2); R19 feedback index and visibility.
begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select no_plan();

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('published', 'author', 'English Novel');
  perform pg_temp.make_novel('vietnamese', 'author', 'Vietnamese Novel', 'approved', 'vi');
  perform pg_temp.make_chapter('chapter', 'published', 1);
  perform pg_temp.make_chapter('refund', 'published', 2);
  perform pg_temp.make_chapter('unfunded', 'published', 3);
  perform pg_temp.make_chapter('vi-chapter', 'vietnamese', 1);
end $$;

select ok(not exists(select from public.glossaries where novel_id = pg_temp.id('vietnamese')), 'Vietnamese novel has no glossary');
select pg_temp.rpc_throws($$select api.start_translation(pg_temp.id('reader'), pg_temp.id('vi-chapter'), 1)$$,
                          'PT400', 'Vietnamese source cannot start translation');
select pg_temp.rpc_is($$select api.start_translation(pg_temp.id('reader'), pg_temp.id('chapter'), 2)->>'status'$$,
                      'started', 'first request creates a processing translation');
select pg_temp.rpc_is($$select api.start_translation(pg_temp.id('author'), pg_temp.id('chapter'), 2)->>'status'$$,
                      'busy', 'second request observes the live lease');
select is((select count(*) from private.ai_quota_charges where chapter_id = pg_temp.id('chapter')),
          1::bigint, 'waiting user is not charged');

select pg_temp.rpc_throws($$select api.save_translation_chunk(pg_temp.id('reader'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter')), '{"2":"Out of range"}', null, 'gemini', 'fixture')$$,
  'PT400', 'chunk rejects an index beyond the source');
select pg_temp.rpc_is($$select api.save_translation_chunk(pg_temp.id('reader'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter')), '{"0":"First"}', null, 'gemini', 'fixture')->>'status'$$,
  'partial', 'first chunk saves without promoting the translation');
update public.chapter_translations set lease_until = now() - interval '1 second' where chapter_id = pg_temp.id('chapter');
select pg_temp.rpc_is($$select api.start_translation(pg_temp.id('author'), pg_temp.id('chapter'), 2)->>'nextIndex'$$,
                      '1', 'expired lease resumes at the first missing source index');
select is((select count(*) from private.ai_quota_charges where chapter_id = pg_temp.id('chapter')),
          1::bigint, 'lease takeover does not consume quota');
select pg_temp.rpc_is($$select api.save_translation_chunk(pg_temp.id('author'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter')), '{"1":"Second"}', null, 'gemini', 'fixture')->>'status'$$,
  'done', 'final chunk promotes translation');

select pg_temp.rpc_is($$select api.start_translation(pg_temp.id('reader'), pg_temp.id('chapter'), 2)->>'stale'$$,
                      'false', 'completed translation is current');
select pg_temp.rpc_lives($$select api.propose_term(pg_temp.id('author'),
  (select id from public.glossaries where novel_id = pg_temp.id('published')), 'Source term', 'Old term', 'other', null)$$,
  'owner adds an approved term');
select pg_temp.rpc_lives($$select api.propose_term(pg_temp.id('reader'),
  (select id from public.glossaries where novel_id = pg_temp.id('published')), 'Source term', 'New term', 'other', null)$$,
  'reader proposes a replacement');
select pg_temp.rpc_throws($$select api.decide_term(pg_temp.id('reader'),
  (select id from public.glossary_terms where target_term = 'New term'), true)$$, 'PT403', 'reader cannot decide own proposal');
select pg_temp.rpc_lives($$select api.decide_term(pg_temp.id('author'),
  (select id from public.glossary_terms where target_term = 'New term'), true)$$, 'owner approves replacement');
select is((select status::text from public.glossary_terms where target_term = 'Old term'), 'superseded', 'old approved term is superseded');
select ok((select version > 1 from public.glossaries where novel_id = pg_temp.id('published')), 'glossary version increases');
select pg_temp.rpc_is($$select api.start_translation(pg_temp.id('reader'), pg_temp.id('chapter'), 2)->>'stale'$$,
                      'true', 'glossary changes mark the cached translation stale');
select pg_temp.rpc_throws($$select api.start_translation(pg_temp.id('reader'), pg_temp.id('chapter'), 2, true)$$,
                          'PT403', 'reader cannot force a new translation');
select pg_temp.rpc_is($$select api.start_translation(pg_temp.id('author'), pg_temp.id('chapter'), 1, true)->>'status'$$,
                      'started', 'owner starts a replacement');
select pg_temp.rpc_is($$select api.save_translation_chunk(pg_temp.id('author'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter') and status = 'processing'),
  '{"0":"Replacement"}', null, 'gemini', 'fixture')->>'status'$$, 'done', 'replacement is promoted');
select is((select paragraphs->>'0' from public.chapter_translations where chapter_id = pg_temp.id('chapter') and is_canonical),
          'Replacement', 'latest completed translation is canonical');
select is((select count(*) from public.chapter_translations where chapter_id = pg_temp.id('chapter') and status = 'superseded'),
          1::bigint, 'old canonical is superseded');
select is((select translated_chapter_count from public.novel_stats where novel_id = pg_temp.id('published')),
          1, 'retranslation does not double-count the chapter');

select pg_temp.rpc_throws($$select api.create_translation_feedback(pg_temp.id('reader'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter') and is_canonical), 1, 'Bad index')$$,
  'PT404', 'feedback requires an existing source index');
select pg_temp.rpc_lives($$select api.create_translation_feedback(pg_temp.id('reader'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter') and is_canonical), 0, 'Sample feedback')$$,
  'reader reports a translated paragraph');
select pg_temp.rpc_lives($$select api.resolve_translation_feedback(pg_temp.id('author'),
  (select id from public.translation_feedback where user_id = pg_temp.id('reader')), 'resolved')$$, 'owner resolves feedback');
select is((select status::text from public.translation_feedback where user_id = pg_temp.id('reader')), 'resolved', 'feedback resolution persists');

insert into private.banned_terms (term, match_type, severity) values ('p103blocked', 'word', 'block');
select pg_temp.rpc_throws($$select api.edit_translation_paragraph(pg_temp.id('author'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter') and is_canonical), 0, 'p103blocked')$$,
  'PT422', 'manual edit checks banned terms');
select pg_temp.rpc_throws($$select api.edit_translation_paragraph(pg_temp.id('author'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter') and is_canonical), 0, '<b>Example</b>')$$,
  'PT422', 'manual edit rejects HTML');
select pg_temp.rpc_throws($$select api.edit_translation_paragraph(pg_temp.id('author'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter') and is_canonical), 0, 'https://example.test')$$,
  'PT422', 'manual edit rejects links');
select pg_temp.rpc_throws($$select api.edit_translation_paragraph(pg_temp.id('author'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter') and is_canonical), 0, repeat('x', 5001))$$,
  'PT400', 'manual edit enforces length');
select pg_temp.rpc_lives($$select api.edit_translation_paragraph(pg_temp.id('author'),
  (select id from public.chapter_translations where chapter_id = pg_temp.id('chapter') and is_canonical), 0, 'Corrected')$$,
  'owner edits the canonical translation');
select ok(exists(select from private.audit_log where actor_id = pg_temp.id('author') and action = 'EDIT_TRANSLATION'
                 and new_data->>'text' = 'Corrected'), 'manual edit is audited');

select pg_temp.rpc_throws($$select api.delete_term(pg_temp.id('reader'),
  (select id from public.glossary_terms where target_term = 'New term'))$$, 'PT403', 'reader cannot delete an approved term');
select pg_temp.rpc_lives($$select api.delete_term(pg_temp.id('author'),
  (select id from public.glossary_terms where target_term = 'New term'))$$, 'owner deletes approved term');
select ok(not exists(select from public.glossary_terms where target_term = 'New term'), 'term is removed');

select pg_temp.rpc_is($$select api.start_translation(pg_temp.id('reader'), pg_temp.id('refund'), 1)->>'status'$$,
                      'started', 'request is charged before contacting a provider');
select pg_temp.rpc_lives($$select api.fail_translation(
  (select id from public.chapter_translations where chapter_id = pg_temp.id('refund')))$$, 'worker marks empty translation failed');
select is((select status::text from public.chapter_translations where chapter_id = pg_temp.id('refund')), 'failed', 'translation is failed');
select ok(not exists(select from private.ai_quota_charges where chapter_id = pg_temp.id('refund')), 'empty failure refunds the charge');

update public.app_config set value = '1' where key = 'quota.translate_chars.reader';
select pg_temp.rpc_throws($$select api.start_translation(pg_temp.id('reader'), pg_temp.id('unfunded'), 1)$$,
                          'PT429', 'over-quota first attempt is rejected');
select ok(not exists(select from public.chapter_translations where chapter_id = pg_temp.id('unfunded'))
          and not exists(select from private.ai_quota_charges where chapter_id = pg_temp.id('unfunded')),
          'rejected attempt leaves neither translation nor quota charge');

select * from finish();
rollback;
