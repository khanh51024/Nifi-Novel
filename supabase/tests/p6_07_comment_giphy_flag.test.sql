begin;
set local search_path = public, extensions;
\set p103_suite 1
\ir helpers/fixtures.sql
select plan(5);

do $$
begin
  perform pg_temp.make_users();
  perform pg_temp.make_novel('thread', 'author', 'Public thread');
end $$;

create function pg_temp.post_gif() returns text language sql as $$
  select pg_temp.rpc($query$
    select api.create_comment(pg_temp.id('reader'), pg_temp.id('thread'), null, null, null,
      '{"provider":"giphy","id":"3o7abKhOpu0NwenH3O","url":"https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif","width":200,"height":150}',
      null, false, 'p607-gif-key')
  $query$)
$$;

select lives_ok('select pg_temp.post_gif()', 'creating a GIF comment works while GIPHY is enabled');

update public.app_config set value = 'false', is_public = false where key = 'feature.giphy';

select throws_ok('select pg_temp.post_gif()', 'PT400', 'Tính năng gửi GIF đang tắt.',
  'GIPHY disabled rejects even an idempotent replay containing a GIF');
select pg_temp.rpc_throws($$
  select api.create_comment(pg_temp.id('reader'), pg_temp.id('thread'), null, null, null,
    '{"provider":"giphy","id":"3o7abKhOpu0NwenH3O","url":"https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif","width":200,"height":150}',
    null, false, 'p607-new-gif-key')
$$, 'PT400', 'GIPHY disabled rejects a new GIF comment');
select pg_temp.rpc_lives($$
  select api.create_comment(pg_temp.id('reader'), pg_temp.id('thread'), null, null, 'Bình luận chữ',
    null, null, false, 'p607-text-key')
$$, 'GIPHY disabled permits a text-only comment');
select is((select count(*) from public.comments where gif is not null and novel_id = pg_temp.id('thread')),
  1::bigint, 'the existing GIF is preserved');

select * from finish();
rollback;
