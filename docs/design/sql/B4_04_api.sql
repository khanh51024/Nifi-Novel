-- RAW EXTRACT Phụ lục B.4. 04_api.sql từ docs/Nifi-Novel-Thiet-ke-v6.pdf
-- Dòng dài có thể bị PDF ngắt xuống dòng; đối chiếu PDF trước khi đưa vào supabase/migrations.

55 hàm ghi trong schema api và hai hàm đọc public.

-- =====================================================================
-- Nifi Novel - Migration 0004: RPC ghi dữ liệu (schema api) - bản 5
-- Gọi từ máy chủ Next.js bằng secret key: supabase.schema('api').rpc('ten_ham', {...}).
-- Tham số p_actor = sub của JWT đã được máy chủ xác minh (getClaims). Máy chủ cũng kiểm tra
-- aal2 với thao tác KD/QT trước khi gọi. Hàm tự kiểm tra quyền, trạng thái khóa, tần suất.
-- Schema api phải được thêm vào "Exposed schemas" của Data API; chỉ service_role có EXECUTE.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Hàm nội bộ dùng chung cho kiểm duyệt
-- ---------------------------------------------------------------------
create or replace function private.novel_hash(n public.novels) returns bytea
language sql immutable set search_path = '' as
$$ select private.content_hash(concat_ws(E'\x1f', n.title, n.title_original,
array_to_string(n.alt_titles, ','),

                                                                            n.author_name, n.description, n.cover_path,
n.is_mature::text)) $$;

-- Mã băm nội dung hiện tại của đối tượng trong hàng chờ (C2: duyệt đúng nội dung đã xem).
create or replace function private.queue_target_hash(q public.moderation_queue) returns bytea
language plpgsql stable security definer set search_path = '' as
$$
declare v bytea;
begin

   if q.revision_id is not null then
       if q.target_type = 'novel' then
          select private.content_hash(concat_ws(E'\x1f', r.title, r.title_original,

array_to_string(r.alt_titles, ','),
                           r.author_name, r.description, r.cover_path, r.is_mature::text)) into v

              from public.novel_revisions r where r.id = q.revision_id;
       else

          select r.content_hash into v from public.chapter_revisions r where r.id = q.revision_id;
       end if;
   elsif q.target_type = 'novel' then
       select private.novel_hash(n) into v from public.novels n where n.id = q.target_id;
   elsif q.target_type = 'chapter' then
       select private.content_hash(c.title || E'\x1f' || c.content) into v from public.chapters c where
c.id = q.target_id;
   elsif q.target_type = 'comment' then
       select private.content_hash(coalesce(c.body, '') || coalesce(c.gif::text, '') ||
coalesce(c.sticker_id::text, ''))

          into v from public.comments c where c.id = q.target_id;
   elsif q.target_type = 'rating' then

       select private.content_hash(r.score::text || coalesce(r.review, '')) into v from
public.novel_ratings r where r.id = q.target_id;

   elsif q.target_type = 'profile' then
       select private.content_hash(concat_ws(E'\x1f', p.display_name, p.bio, p.avatar_path)) into v
          from public.profiles p where p.id = q.target_id;

   end if;
   return v;
end $$;

create or replace function private.target_owner(p_type public.target_type, p_id uuid) returns uuid
language sql stable security definer set search_path = '' as
$$

   select case p_type
       when 'novel' then (select uploader_id from public.novels where id = p_id)
       when 'chapter' then (select n.uploader_id from public.chapters c join public.novels n on n.id =

c.novel_id where c.id = p_id)
       when 'comment' then (select user_id from public.comments where id = p_id)
       when 'rating' then (select user_id from public.novel_ratings where id = p_id)
       when 'profile' then p_id
       when 'glossary_term' then (select proposed_by from public.glossary_terms where id = p_id)

   end
$$;

create or replace function private.enqueue(p_type public.target_type, p_id uuid, p_source
public.queue_source,

   p_revision uuid default null, p_priority int default 0, p_auto jsonb default null) returns uuid
language plpgsql security definer set search_path = '' as
$$
declare q public.moderation_queue; v_id uuid;
begin

   insert into public.moderation_queue (target_type, target_id, revision_id, source, priority,
auto_result)

   values (p_type, p_id, p_revision, p_source, p_priority, p_auto)
   -- R1: một mục chờ cho mỗi (đối tượng, bản sửa). Khi gộp: không đổi revision_id; nguồn "gửi
duyệt",
   -- "bản sửa", "kháng nghị" thắng nguồn "báo cáo", "AI gắn cờ" để quyết định vẫn áp dụng đúng
nội dung.
   on conflict (target_type, target_id, (coalesce(revision_id, '00000000-0000-0000-0000-
000000000000'::uuid)))

         where status = 'pending'
   do update set source = case when excluded.source in ('submit','revision','appeal') then
excluded.source

                                                      else public.moderation_queue.source end,
                             priority = greatest(public.moderation_queue.priority, excluded.priority),
                             auto_result = coalesce(public.moderation_queue.auto_result, '{}') ||
coalesce(excluded.auto_result, '{}')
   returning * into q;
   update public.moderation_queue set content_hash = private.queue_target_hash(q) where id = q.id;
   return q.id;
end $$;

create or replace function private.notify(p_user uuid, p_type public.notification_type, p_data jsonb,
   p_novel uuid default null, p_chapter uuid default null, p_comment uuid default null, p_actor uuid

default null)
returns void language sql security definer set search_path = '' as
$$ insert into public.notifications (user_id, type, actor_id, novel_id, chapter_id, comment_id, data)

     select p_user, p_type, p_actor, p_novel, p_chapter, p_comment, coalesce(p_data, '{}')
     where p_user is not null $$;

create or replace function private.slugify(p_text text) returns text
language sql stable set search_path = '' as
$$ select trim(both '-' from left(regexp_replace(lower(extensions.unaccent(coalesce(p_text, ''))), '[^a-
z0-9]+', '-', 'g'), 100)) $$;

-- =====================================================================

-- 1. Tài khoản

-- =====================================================================

create or replace function api.update_profile(p_actor uuid, p_display_name text, p_bio text,

p_avatar_path text, p_public_favorites boolean) returns void

language plpgsql security definer set search_path = '' as

$$

declare v_check text;

begin

perform private.set_actor(p_actor);

perform private.assert_active(p_actor);

perform private.enforce_rate_limit('profile:' || p_actor, 10, 3600);

v_check := private.check_banned_terms(concat_ws(' ', p_display_name, p_bio));  -- M12

    if v_check = 'block' then perform private.raise('PT422', 'Tên hiển thị hoặc giới thiệu chứa từ ngữ

không phù hợp'); end if;

    if p_avatar_path is not null and p_avatar_path !~ ('^' || p_actor::text || '/[a-f0-9]{16,64}\.webp$')

then

    perform private.raise('PT400', 'Đường dẫn ảnh đại diện không hợp lệ');

    end if;

    update public.profiles set display_name = normalize(trim(p_display_name), NFC), bio = normalize(p_bio,

NFC),

         avatar_path = p_avatar_path, public_favorites = coalesce(p_public_favorites, public_favorites)

    where id = p_actor;

    -- Tài khoản tin cậy thấp: ảnh đại diện, giới thiệu vào hàng chờ (M11)

    if v_check = 'review' or ((select trust_level from public.profiles where id = p_actor) = 0 and

p_avatar_path is not null) then

    perform private.enqueue('profile', p_actor, 'submit', null, 2);

    end if;

end $$;

create or replace function api.change_username(p_actor uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as
$$
declare p public.profiles;
begin

   perform private.set_actor(p_actor);
   p := private.assert_active(p_actor);
   if p.username_changed_at > now() - interval '30 days' then

       perform private.raise('PT429', 'Chỉ đổi tên đăng nhập 30 ngày một lần');
   end if;
   if private.check_banned_terms(p_username) is not null then perform private.raise('PT422', 'Tên đăng

nhập không phù hợp'); end if;
   begin
       update public.profiles set username = lower(p_username), username_changed_at = now() where id =

p_actor;
   exception when unique_violation then perform private.raise('PT409', 'Tên đăng nhập đã có người dùng');
   end;

end $$;

create or replace function api.update_settings(p_actor uuid, p_reader jsonb, p_voice jsonb, p_notify
jsonb,

   p_show_mature boolean, p_birth_year_confirmed boolean default false) returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   if p_show_mature and not coalesce(p_birth_year_confirmed, false) then

       perform private.raise('PT400', 'Cần xác nhận đủ 18 tuổi đểxem nội dung 18+'); -- M2
   end if;
   update public.user_settings set

       reader = coalesce(p_reader, reader), voice = coalesce(p_voice, voice),
       notify = coalesce(p_notify, notify), show_mature = coalesce(p_show_mature, show_mature)
   where user_id = p_actor;
end $$;

create or replace function api.request_author(p_actor uuid, p_message text) returns uuid
language plpgsql security definer set search_path = '' as
$$
declare v uuid;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   if private.has_role(p_actor, 'author') then perform private.raise('PT409', 'Bạn đã là tác giả'); end
if;
   begin

       insert into public.author_requests (user_id, message) values (p_actor, p_message) returning id into
v;

   exception when unique_violation then perform private.raise('PT409', 'Bạn đã có yêu cầu đang chờ
duyệt');

   end;
   return v;
end $$;

-- Xóa tài khoản (M17): chọn chuyển giao truyện cho tài khoản hệ thống hoặc gỡ truyện.
-- Trả về danh sách tệp Storage cần xóa; máy chủ xóa tệp rồi gọi auth.admin.deleteUser().
create or replace function api.prepare_account_deletion(p_actor uuid, p_novel_policy text) returns jsonb
language plpgsql security definer set search_path = '' as
$$
declare v_system uuid; v_files jsonb; v_covers jsonb;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   if p_novel_policy not in ('transfer','remove') then perform private.raise('PT400', 'Lựa chọn không hợp
lệ'); end if;
   select id into v_system from public.profiles where is_system limit 1;
   if v_system is null then perform private.raise('PT409', 'Chưa cấu hình tài khoản hệ thống'); end if;
-- R17
   if p_novel_policy = 'remove' then

       select coalesce(jsonb_agg(cover_path) filter (where cover_path is not null), '[]') into v_covers
          from public.novels where uploader_id = p_actor;

       delete from public.moderation_queue m using public.novels n
         where m.status = 'pending' and m.target_type = 'novel' and m.target_id = n.id and n.uploader_id =

p_actor;
       update public.novels set deleted_at = now(), cover_path = null, uploader_id = v_system where

uploader_id = p_actor;
   else
       update public.novels set uploader_id = v_system where uploader_id = p_actor;
   end if;
   select jsonb_build_object('avatars', coalesce(jsonb_agg(avatar_path) filter (where avatar_path is not

null), '[]'),
                                                   'covers', coalesce(v_covers, '[]'))

       into v_files from public.profiles where id = p_actor;
   return v_files;
end $$;

-- =====================================================================
-- 2. Truyện, chương (tác giả)
-- =====================================================================
create or replace function private.assert_author_of(p_actor uuid, p_novel uuid) returns public.novels
language plpgsql stable security definer set search_path = '' as
$$
declare n public.novels;
begin

   select * into n from public.novels where id = p_novel;
   if not found or n.deleted_at is not null then perform private.raise('PT404', 'Không tìm thấy truyện');
end if;
   if n.uploader_id <> p_actor and not private.is_staff(p_actor) then

       perform private.raise('PT403', 'Bạn không phải chủ truyện');
   end if;
   return n;
end $$;

create or replace function private.set_novel_genres(p_novel uuid, p_genres smallint[]) returns void
language plpgsql security definer set search_path = '' as
$$ begin

   if p_genres is null then return; end if;
   if cardinality(p_genres) not between 1 and 5 then perform private.raise('PT400', 'Chọn từ 1 đến 5 thể
loại'); end if;
   delete from public.novel_genres where novel_id = p_novel and genre_id <> all (p_genres);
   insert into public.novel_genres (novel_id, genre_id)
   select p_novel, g from unnest(p_genres) g on conflict do nothing;
end $$;

-- p_data: {title, title_original, alt_titles[], author_name, source_lang, origin_lang, status,

--             is_mature, description, genre_ids[], rights_confirmed}

create or replace function api.create_novel(p_actor uuid, p_data jsonb) returns jsonb

language plpgsql security definer set search_path = '' as

$$

declare v_id uuid; v_slug text; v_base text; i int := 0;

begin

perform private.set_actor(p_actor);

perform private.assert_active(p_actor);

    if not private.has_role(p_actor, 'author') and not private.is_staff(p_actor) then

    perform private.raise('PT403', 'Cần quyền tác giả');

    end if;

    if not coalesce((p_data ->> 'rights_confirmed')::boolean, false) then

    perform private.raise('PT400', 'Cần xác nhận có quyền đăng tải nội dung');                     -- M1

    end if;

perform private.enforce_rate_limit('novel_create:' || p_actor, 5, 86400);

v_base := coalesce(nullif(private.slugify(p_data ->> 'title'), ''), 'truyen');

v_slug := v_base;

    while exists (select 1 from public.novels where slug = v_slug)

       or exists (select 1 from public.novel_slug_history where old_slug = v_slug) loop

    i := i + 1; v_slug := v_base || '-' || i;

    end loop;

    insert into public.novels (slug, title, title_original, alt_titles, author_name, uploader_id,

source_lang,

                             origin_lang, status, is_mature, description, rights_confirmed_at)

    values (v_slug, normalize(trim(p_data ->> 'title'), NFC), p_data ->> 'title_original',

             coalesce(array(select jsonb_array_elements_text(p_data -> 'alt_titles')), '{}'),

             p_data ->> 'author_name', p_actor, (p_data ->> 'source_lang')::public.lang,

             (p_data ->> 'origin_lang')::public.lang, coalesce((p_data ->> 'status')::public.novel_status,

'ongoing'),

             coalesce((p_data ->> 'is_mature')::boolean, false), normalize(p_data ->> 'description', NFC),

now())

    returning id into v_id;

perform private.set_novel_genres(v_id, array(select jsonb_array_elements_text(p_data ->

'genre_ids')::smallint));

    return jsonb_build_object('id', v_id, 'slug', v_slug);

end $$;

-- Sửa truyện (C1): nháp/bị từ chối sửa trực tiếp; đang chờ duyệt -> 409 (C2);
-- đã duyệt -> tạo bản sửa chờ duyệt, bản công khai giữ nguyên. Trạng thái tiến độ, thể loại áp
dụng ngay.
create or replace function api.update_novel(p_actor uuid, p_novel uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as
$$
declare n public.novels; v_rev uuid; v_staff_edit boolean;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   n := private.assert_author_of(p_actor, p_novel);
   v_staff_edit := n.uploader_id <> p_actor;
   -- R4: ảnh bìa phải nằm trong thư mục của chính truyện (máy chủ đã xử lý và ghi tệp vào bucket
covers-draft)
   if p_data ? 'cover_path' and p_data ->> 'cover_path' is not null

         and p_data ->> 'cover_path' !~ ('^' || p_novel::text || '/[a-f0-9]{16,64}\.webp$') then
       perform private.raise('PT400', 'Đường dẫn ảnh bìa không hợp lệ');
   end if;
   if p_data ? 'status' then
       update public.novels set status = (p_data ->> 'status')::public.novel_status where id = p_novel;
   end if;
   if p_data ? 'genre_ids' then
       perform private.set_novel_genres(p_novel, array(select jsonb_array_elements_text(p_data ->
'genre_ids')::smallint));

   end if;
   if not (p_data ?|
array['title','title_original','alt_titles','author_name','description','cover_path','is_mature']) then

       return jsonb_build_object('mode', 'direct');
   end if;
   if n.moderation_status = 'pending' then

       perform private.raise('PT409', 'Truyện đang chờ duyệt, hãy rút lại trước khi sửa');
   end if;
   if n.moderation_status in ('draft','rejected') or v_staff_edit then

       update public.novels set
          title = coalesce(normalize(p_data ->> 'title', NFC), title),
          title_original = case when p_data ? 'title_original' then p_data ->> 'title_original' else

title_original end,
          alt_titles = case when p_data ? 'alt_titles' then array(select jsonb_array_elements_text(p_data ->

'alt_titles')) else alt_titles end,
          author_name = case when p_data ? 'author_name' then p_data ->> 'author_name' else author_name end,
          description = case when p_data ? 'description' then normalize(p_data ->> 'description', NFC) else

description end,
          cover_path = case when p_data ? 'cover_path' then p_data ->> 'cover_path' else cover_path end,
          is_mature = coalesce((p_data ->> 'is_mature')::boolean, is_mature)

       where id = p_novel;
       if v_staff_edit then -- T2: QT sửa trực tiếp, ghi kiểm toán, báo chủ truyện

          insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
          values (p_actor, 'STAFF_EDIT', 'novels', p_novel::text, to_jsonb(n), p_data);
          perform private.notify(n.uploader_id, 'moderation_result', jsonb_build_object('event',
'staff_edit'), p_novel);
       end if;
       return jsonb_build_object('mode', 'direct');
   end if;
   if exists (select 1 from public.novel_revisions where novel_id = p_novel and status = 'pending') then
       perform private.raise('PT409', 'Đã có bản sửa đang chờ duyệt');
   end if;
   insert into public.novel_revisions (novel_id, proposed_by, title, title_original, alt_titles,
author_name,

                                                                     description, cover_path, is_mature)
   values (p_novel, p_actor,

                  coalesce(normalize(p_data ->> 'title', NFC), n.title),
                  case when p_data ? 'title_original' then p_data ->> 'title_original' else n.title_original
end,
                  case when p_data ? 'alt_titles' then array(select jsonb_array_elements_text(p_data ->
'alt_titles')) else n.alt_titles end,
                  case when p_data ? 'author_name' then p_data ->> 'author_name' else n.author_name end,
                  case when p_data ? 'description' then normalize(p_data ->> 'description', NFC) else
n.description end,
                  case when p_data ? 'cover_path' then p_data ->> 'cover_path' else n.cover_path end,
                  coalesce((p_data ->> 'is_mature')::boolean, n.is_mature))
   returning id into v_rev;
   perform private.enqueue('novel', p_novel, 'revision', v_rev, 1);
   return jsonb_build_object('mode', 'revision', 'revisionId', v_rev);
end $$;

create or replace function api.submit_novel(p_actor uuid, p_novel uuid) returns uuid
language plpgsql security definer set search_path = '' as
$$
declare n public.novels; v_check text;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   n := private.assert_author_of(p_actor, p_novel);
   if n.moderation_status not in ('draft','rejected') then perform private.raise('PT409', 'Truyện không ở
trạng thái nháp'); end if;
   if n.description is null or n.cover_path is null

         or not exists (select 1 from public.novel_genres where novel_id = p_novel) then
       perform private.raise('PT400', 'Cần có mô tả, ảnh bìa và ít nhất một thểloại');
   end if;
   perform private.enforce_rate_limit('submit:' || p_actor, private.role_limit(p_actor,
'rate.submit_per_hour', 5), 3600);
   v_check := private.check_banned_terms(concat_ws(' ', n.title, n.author_name, n.description));
   if v_check = 'block' then perform private.raise('PT422', 'Nội dung chứa từ ngữ bị cấm'); end if;
   update public.novels set moderation_status = 'pending' where id = p_novel;
   return private.enqueue('novel', p_novel, 'submit', null, case when v_check = 'review' then 5 else 1
end,

                                             case when v_check = 'review' then '{"keyword":"review"}'::jsonb end);
end $$;

create or replace function api.set_novel_hidden(p_actor uuid, p_novel uuid, p_hidden boolean) returns
void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   perform private.assert_author_of(p_actor, p_novel);

   update public.novels set author_hidden = p_hidden where id = p_novel;  -- M15
end $$;

create or replace function api.delete_novel(p_actor uuid, p_novel uuid) returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   perform private.assert_author_of(p_actor, p_novel);
   update public.novels set deleted_at = now() where id = p_novel; -- giữ slug, không dùng lại (M15)
   delete from public.moderation_queue where target_type = 'novel' and target_id = p_novel and status =
'pending';
end $$;

-- Tạo nhiều chương nháp một lần (M7): p_chapters = [{number, title, content, label}], tối đa 200.
create or replace function api.create_chapters(p_actor uuid, p_novel uuid, p_chapters jsonb) returns
uuid[]
language plpgsql security definer set search_path = '' as
$$
declare v_ids uuid[];
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   perform private.assert_author_of(p_actor, p_novel);
   if jsonb_typeof(p_chapters) <> 'array' or jsonb_array_length(p_chapters) not between 1 and 200 then

       perform private.raise('PT400', 'Mỗi lần tạo từ 1 đến 200 chương');
   end if;
   perform private.enforce_rate_limit('chapter_create:' || p_actor, 2000, 86400);
   begin

       with ins as (
          insert into public.chapters (novel_id, number, label, volume, title, content)
          select p_novel, (c ->> 'number')::int, c ->> 'label', (c ->> 'volume')::smallint,
                       normalize(trim(c ->> 'title'), NFC), normalize(c ->> 'content', NFC)
              from jsonb_array_elements(p_chapters) c
          returning id)

       select array_agg(id) into v_ids from ins;
   exception when unique_violation then perform private.raise('PT409', 'Trùng sốchương');
   end;
   return v_ids;
end $$;

-- Sửa chương: cùng quy tắc với truyện (C1, C2).
create or replace function api.update_chapter(p_actor uuid, p_chapter uuid, p_title text, p_content
text,

   p_label text default null, p_volume smallint default null) returns jsonb
language plpgsql security definer set search_path = '' as
$$
declare c public.chapters; n public.novels; v_rev uuid;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select * into c from public.chapters where id = p_chapter and deleted_at is null;
   if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;
   n := private.assert_author_of(p_actor, c.novel_id);
   if c.moderation_status = 'pending' then perform private.raise('PT409', 'Chương đang chờ duyệt, hãy rút
lại trước khi sửa'); end if;
   -- R23: nhãn, số quyển là thông tin sắp xếp, áp dụng ngay như trạng thái tiến độ của truyện
   if p_label is not null or p_volume is not null then

       if private.check_banned_terms(p_label) = 'block' then perform private.raise('PT422', 'Nhãn chương
không phù hợp'); end if;

       update public.chapters set label = coalesce(p_label, label), volume = coalesce(p_volume, volume)
where id = p_chapter;

   end if;
   if p_title is null and p_content is null then return jsonb_build_object('mode', 'direct'); end if;
   if c.moderation_status in ('draft','rejected') or n.uploader_id <> p_actor then

       update public.chapters set title = coalesce(normalize(p_title, NFC), title),
                    content = coalesce(normalize(p_content, NFC), content)

         where id = p_chapter;
       if n.uploader_id <> p_actor then

          insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
          values (p_actor, 'STAFF_EDIT', 'chapters', p_chapter::text, jsonb_build_object('title', c.title),

                         jsonb_build_object('title', p_title));
       end if;
       return jsonb_build_object('mode', 'direct');
   end if;
   if exists (select 1 from public.chapter_revisions where chapter_id = p_chapter and status = 'pending')
then
       perform private.raise('PT409', 'Đã có bản sửa đang chờ duyệt');
   end if;
   insert into public.chapter_revisions (chapter_id, proposed_by, title, content, content_hash)
   values (p_chapter, p_actor, coalesce(normalize(p_title, NFC), c.title), coalesce(normalize(p_content,
NFC), c.content),

                  private.content_hash(coalesce(normalize(p_title, NFC), c.title) || E'\x1f' ||
coalesce(normalize(p_content, NFC), c.content)))

   returning id into v_rev;
   perform private.enqueue('chapter', p_chapter, 'revision', v_rev, 1);
   return jsonb_build_object('mode', 'revision', 'revisionId', v_rev);
end $$;

-- Gửi duyệt nhiều chương; tần suất tính theo lượt gửi, không theo số chương (M7).
create or replace function api.submit_chapters(p_actor uuid, p_chapter_ids uuid[]) returns int
language plpgsql security definer set search_path = '' as
$$
declare c public.chapters; v_n int := 0; v_check text; v_dup boolean; v_trust int;
begin

   perform private.set_actor(p_actor);
   select trust_level into v_trust from private.assert_active(p_actor);
   perform private.enforce_rate_limit('submit:' || p_actor, private.role_limit(p_actor,
'rate.submit_per_hour', 5), 3600);
   for c in select * from public.chapters where id = any (p_chapter_ids) and deleted_at is null for
update loop

       perform private.assert_author_of(p_actor, c.novel_id);
       if c.moderation_status not in ('draft','rejected') then continue; end if;
       v_check := private.check_banned_terms(c.title || ' ' || c.content);
       if v_check = 'block' then perform private.raise('PT422', 'Chương ' || c.number || ' chứa từ ngữ bị
cấm'); end if;
       v_dup := exists (select 1 from public.chapters o join public.novels n on n.id = o.novel_id

                                      where o.content_hash = c.content_hash and o.id <> c.id and n.uploader_id <> p_actor
                                         and o.moderation_status = 'approved');

       update public.chapters set moderation_status = 'pending' where id = c.id;
       perform private.enqueue('chapter', c.id, 'submit', null,

          case when v_dup or v_check = 'review' then 6 when v_trust = 0 then 2 else 0 end,
          case when v_dup or v_check is not null then jsonb_build_object('duplicate', v_dup, 'keyword',
v_check) end);
       v_n := v_n + 1;
   end loop;
   return v_n;
end $$;

-- Rút lại bản đang chờ duyệt (L15): pending -> draft, hoặc bản sửa -> withdrawn.

create or replace function api.withdraw_submission(p_actor uuid, p_target_type public.target_type,

p_target uuid)

returns void language plpgsql security definer set search_path = '' as

$$

declare v_novel uuid;

begin

perform private.set_actor(p_actor);

perform private.assert_active(p_actor);

v_novel := case p_target_type when 'novel' then p_target else private.chapter_novel(p_target) end;

perform private.assert_author_of(p_actor, v_novel);

    delete from public.moderation_queue where target_type = p_target_type and target_id = p_target and

status = 'pending'

       and source in ('submit','revision');                             -- R1: giữ mục báo cáo

    if p_target_type = 'novel' then

    update public.novel_revisions set status = 'withdrawn', decided_at = now() where novel_id = p_target

and status = 'pending';

    update public.novels set moderation_status = 'draft' where id = p_target and moderation_status =

'pending';

    else

    update public.chapter_revisions set status = 'withdrawn', decided_at = now() where chapter_id =

p_target and status = 'pending';

    update public.chapters set moderation_status = 'draft' where id = p_target and moderation_status =

'pending';

    end if;

end $$;

-- Sắp xếp lại chương (L21): đánh số lại 1..n theo thứ tự truyền vào, trong một giao dịch.
create or replace function api.reorder_chapters(p_actor uuid, p_novel uuid, p_order uuid[]) returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   perform private.assert_author_of(p_actor, p_novel);
   if (select count(*) from public.chapters where novel_id = p_novel and deleted_at is null) <>
cardinality(p_order)

         or exists (select 1 from unnest(p_order) x where not exists
                             (select 1 from public.chapters where id = x and novel_id = p_novel and deleted_at is

null)) then
       perform private.raise('PT400', 'Danh sách phải gồm đúng mọi chương của truyện');

   end if;
   set constraints public.chapters_novel_number_key deferred;
   update public.chapters c set number = o.ord

       from unnest(p_order) with ordinality o(id, ord) where c.id = o.id and c.number <> o.ord;
   -- Chương đã xóa mềm được đẩy ra sau để không trùng số

   update public.chapters c set number = cardinality(p_order) + q.rn
       from (select id, row_number() over (order by number) rn from public.chapters
                  where novel_id = p_novel and deleted_at is not null) q where c.id = q.id;

end $$;

create or replace function api.delete_chapter(p_actor uuid, p_chapter uuid) returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   perform private.assert_author_of(p_actor, private.chapter_novel(p_chapter));
   update public.chapters set deleted_at = now() where id = p_chapter and deleted_at is null;
   delete from public.moderation_queue where target_type = 'chapter' and target_id = p_chapter and status
= 'pending';
end $$;

-- =====================================================================
-- 3. Kiểm duyệt
-- =====================================================================
-- Kết quả AI (gọi trong after() bằng secret key, p_actor = null).
-- L2: điểm thấp chỉ tự duyệt khi người đăng đủ tin cậy; L3: điểm cao -> rejected, được kháng nghị.
create or replace function api.record_auto_moderation(p_queue uuid, p_decision public.auto_decision,
p_result jsonb)
returns text language plpgsql security definer set search_path = '' as
$$
declare q public.moderation_queue; v_owner uuid; v_trust int;
begin

   perform private.set_actor(null);
   select * into q from public.moderation_queue where id = p_queue and status = 'pending' for update;
   if not found then return 'skipped'; end if;
   update public.moderation_queue set auto_decision = p_decision, auto_result = coalesce(auto_result,
'{}') || coalesce(p_result, '{}')

     where id = p_queue;
   v_owner := private.target_owner(q.target_type, q.target_id);
   select trust_level into v_trust from public.profiles where id = v_owner;
   if p_decision = 'approve' and q.source in ('submit','revision') and coalesce(q.priority, 0) < 5

         and coalesce(v_trust, 0) >= private.config_int('moderation.auto_approve_trust', 2)
         and (q.target_type <> 'chapter' or private.novel_public(private.chapter_novel(q.target_id))) then
       perform private.apply_decision(q, true, 'Tự động duyệt', null);
       return 'approved';
   elsif p_decision = 'reject' and q.source in ('submit','revision') then
       perform private.apply_decision(q, false, 'Hệ thống tự động đánh giá vi phạm; bạn có thểyêu cầu xem
xét lại', null);
       return 'rejected';
   elsif p_decision = 'reject' and q.target_type in ('comment','rating') then
       perform private.apply_decision(q, false, 'Hệ thống tự động ẩn', null);
       return 'rejected';
   end if;
   update public.moderation_queue set priority = least(priority + case when p_decision = 'review' then 3
else 1 end, 9)
     where id = p_queue;
   return 'manual';
end $$;

-- R7: kết quả AI cho bình luận, đánh giá, hồ sơ chưa có mục hàng chờ (nội dung sạch qua bộ lọc từ
khóa).
-- Mục hàng chờ chỉ được tạo khi AI không cho qua; "approve" không tạo mục để hàng chờ không phình.
create or replace function api.record_auto_moderation_target(p_target_type public.target_type, p_target
uuid,

   p_decision public.auto_decision, p_result jsonb) returns text
language plpgsql security definer set search_path = '' as
$$
declare v_q uuid;
begin

   perform private.set_actor(null);
   if p_target_type not in ('comment','rating','profile') then

       perform private.raise('PT400', 'Truyện, chương dùng api.record_auto_moderation với mã hàng chờ');
   end if;
   select id into v_q from public.moderation_queue

     where target_type = p_target_type and target_id = p_target and status = 'pending' and revision_id is
null;

   if v_q is null then
       if p_decision = 'approve' then return 'ok'; end if;
       if private.target_owner(p_target_type, p_target) is null and p_target_type <> 'comment' then return

'skipped'; end if;
       v_q := private.enqueue(p_target_type, p_target, 'ai_flag', null, 3, p_result);

   end if;
   return api.record_auto_moderation(v_q, p_decision, p_result);
end $$;

-- Áp dụng quyết định (dùng chung cho AI và người).
create or replace function private.apply_decision(q public.moderation_queue, p_approve boolean, p_reason

text, p_reviewer uuid,
   p_extra jsonb default null)

returns void language plpgsql security definer set search_path = '' as
$$
declare r_n public.novel_revisions; r_c public.chapter_revisions; v_owner uuid; v_novel uuid;
begin

   v_owner := private.target_owner(q.target_type, q.target_id);
   update public.moderation_queue set status = case when p_approve then 'approved' else 'rejected'
end::public.queue_status,

                reviewer_id = p_reviewer, decision_reason = p_reason, decided_at = now()
     where id = q.id;

   if q.source in ('submit','revision','appeal') and q.target_type in ('novel','chapter') then
       if q.revision_id is not null then
          if q.target_type = 'novel' then
              select * into r_n from public.novel_revisions where id = q.revision_id;
              if p_approve then
                  update public.novels set title = r_n.title, title_original = r_n.title_original, alt_titles =

r_n.alt_titles,
                               author_name = r_n.author_name, description = r_n.description, cover_path =

r_n.cover_path,
                               is_mature = r_n.is_mature where id = q.target_id;

              end if;
              update public.novel_revisions set status = case when p_approve then 'approved' else 'rejected'
end::public.revision_status,

                           decided_at = now() where id = q.revision_id;
          else

              select * into r_c from public.chapter_revisions where id = q.revision_id;
              if p_approve then

                  update public.chapters set title = r_c.title, content = r_c.content where id = q.target_id;
              end if;
              update public.chapter_revisions set status = case when p_approve then 'approved' else 'rejected'
end::public.revision_status,

                           decided_at = now() where id = q.revision_id;
          end if;
       elsif q.target_type = 'novel' then
          update public.novels set moderation_status = case when p_approve then 'approved' else 'rejected'
end::public.moderation_status

            where id = q.target_id;
       else

          update public.chapters set moderation_status = case when p_approve then 'approved' else 'rejected'
end::public.moderation_status

            where id = q.target_id;
       end if;
       v_novel := case q.target_type when 'novel' then q.target_id else private.chapter_novel(q.target_id)
end;
       perform private.notify(v_owner, 'moderation_result',

          jsonb_build_object('targetType', q.target_type, 'targetId', q.target_id, 'approved', p_approve,
                                             'reason', p_reason, 'queueId', q.id, 'canAppeal', not p_approve and q.source <>

'appeal')
              || coalesce(p_extra, '{}'),

          v_novel);
   elsif q.target_type in ('comment','rating') then

       if q.target_type = 'comment' then
          update public.comments set moderation_status = case when p_approve then 'approved' else 'rejected'

end::public.moderation_status
            where id = q.target_id;

       else
          update public.novel_ratings set moderation_status = case when p_approve then 'approved' else

'rejected' end::public.moderation_status
            where id = q.target_id;

       end if;
   elsif q.target_type in ('novel','chapter') and not p_approve then

       -- Báo cáo đúng với truyện/chương đã công khai: gỡ xuống
       if q.target_type = 'novel' then update public.novels set moderation_status = 'rejected' where id =
q.target_id;
       else update public.chapters set moderation_status = 'rejected' where id = q.target_id; end if;
       perform private.notify(v_owner, 'moderation_result',

          jsonb_build_object('targetType', q.target_type, 'targetId', q.target_id, 'approved', false,
                                             'reason', p_reason, 'queueId', q.id, 'canAppeal', true) || coalesce(p_extra,

'{}'),
          case when q.target_type = 'novel' then q.target_id else private.chapter_novel(q.target_id) end);

   elsif q.target_type = 'profile' and not p_approve then
       update public.profiles set bio = null, avatar_path = null, display_name = username::text where id =

q.target_id;
       perform private.notify(q.target_id, 'warning', jsonb_build_object('reason', p_reason));

   end if;

   -- Đóng báo cáo liên quan và báo cho người báo cáo
   with closed as (

       update public.reports set status = case when p_approve then 'dismissed' else 'resolved'
end::public.report_status,

                    handled_by = p_reviewer, handled_at = now(), resolution_note = p_reason
         where target_type = q.target_type and target_id = q.target_id and status = 'open'
       returning reporter_id)
   insert into public.notifications (user_id, type, data)
   select reporter_id, 'report_result', jsonb_build_object('targetType', q.target_type, 'actionTaken',
not p_approve)
       from closed where reporter_id is not null;
end $$;

-- Quyết định của KD (C2: p_content_hash phải khớp nội dung hiện tại, lệch -> 409).

create or replace function api.decide_moderation(p_actor uuid, p_queue uuid, p_approve boolean, p_reason

text,

p_content_hash text) returns void

language plpgsql security definer set search_path = '' as

$$

declare q public.moderation_queue;

begin

perform private.set_actor(p_actor);

perform private.assert_staff(p_actor);

    select * into q from public.moderation_queue where id = p_queue for update;

    if not found or q.status <> 'pending' then perform private.raise('PT409', 'Mục đã được xửlý'); end

if;

    if encode(private.queue_target_hash(q), 'hex') is distinct from p_content_hash then

     perform private.raise('PT409', 'Nội dung đã thay đổi sau khi bạn mở, hãy tải lại');

    end if;

    if p_approve and q.target_type = 'chapter' and q.source = 'submit'

       and not private.novel_public(private.chapter_novel(q.target_id)) then

     perform private.raise('PT409', 'Cần duyệt truyện trước khi duyệt chương');                      -- L1

    end if;

    if not p_approve and coalesce(trim(p_reason), '') = '' then perform private.raise('PT400', 'Cần ghi lý

do'); end if;

perform private.apply_decision(q, p_approve, p_reason, p_actor);

end $$;

-- Kháng nghị một quyết định từ chối (L3), một lần cho mỗi quyết định.

create or replace function api.appeal(p_actor uuid, p_queue uuid, p_message text) returns uuid

language plpgsql security definer set search_path = '' as

$$

declare q public.moderation_queue; v uuid;

begin

perform private.set_actor(p_actor);

perform private.assert_active(p_actor);

    select * into q from public.moderation_queue where id = p_queue;

    if not found or q.status <> 'rejected' or q.source = 'appeal' then perform private.raise('PT409',

'Không thểkháng nghị mục này'); end if;

    if private.target_owner(q.target_type, q.target_id) <> p_actor then perform private.raise('PT403',

'Không phải nội dung của bạn'); end if;

    if exists (select 1 from public.moderation_queue where appeal_of = p_queue) then

     perform private.raise('PT409', 'Bạn đã kháng nghị quyết định này');

    end if;

    if exists (select 1 from public.moderation_queue where target_type = q.target_type and target_id =

q.target_id

               and status = 'pending' and revision_id is not distinct from q.revision_id) then

     perform private.raise('PT409', 'Nội dung này đang có mục chờ duyệt khác');           -- R18

    end if;

    insert into public.moderation_queue (target_type, target_id, revision_id, content_hash, source,

priority, appeal_of, appeal_message)

    values (q.target_type, q.target_id, q.revision_id, private.queue_target_hash(q), 'appeal', 7, p_queue,

p_message)

    returning id into v;

    if q.revision_id is not null then

     if q.target_type = 'novel' then update public.novel_revisions set status = 'pending', decided_at =

null where id = q.revision_id;

     else update public.chapter_revisions set status = 'pending', decided_at = null where id =

q.revision_id; end if;

    end if;

    return v;

end $$;

create or replace function api.set_comment_visibility(p_actor uuid, p_comment uuid, p_visible boolean,
p_reason text)
returns void language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_staff(p_actor);
   update public.comments set moderation_status = case when p_visible then 'approved' else 'rejected'
end::public.moderation_status

     where id = p_comment;
   insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
   values (p_actor, case when p_visible then 'UNHIDE' else 'HIDE' end, 'comments', p_comment::text,
jsonb_build_object('reason', p_reason));
end $$;

-- Báo cáo: trọng số theo độ tin cậy và tuổi tài khoản (L5).
create or replace function api.create_report(p_actor uuid, p_target_type public.target_type, p_target
uuid,

   p_reason public.report_reason, p_detail text) returns uuid
language plpgsql security definer set search_path = '' as
$$
declare p public.profiles; v uuid; v_weight int;
begin

   perform private.set_actor(p_actor);
   p := private.assert_active(p_actor);
   perform private.enforce_rate_limit('report:' || p_actor, 10, 3600);
   -- R11: chỉ báo cáo nội dung đang tồn tại và đang hiển thị với người báo cáo
   if not (case p_target_type

          when 'novel' then private.novel_public(p_target)
          when 'chapter' then exists (select 1 from public.chapters c where c.id = p_target and
c.moderation_status = 'approved'

                                                              and c.deleted_at is null and private.novel_public(c.novel_id))
          when 'comment' then exists (select 1 from public.comments c where c.id = p_target and c.deleted_at
is null

                                                              and c.moderation_status in ('approved','flagged') and
private.novel_public(c.novel_id))

          when 'rating' then exists (select 1 from public.novel_ratings r where r.id = p_target and
r.moderation_status = 'approved')

          when 'glossary_term' then exists (select 1 from public.glossary_terms t where t.id = p_target and
t.status = 'approved')

          when 'profile' then exists (select 1 from public.profiles pf where pf.id = p_target and not
pf.is_system)

       end) then
       perform private.raise('PT404', 'Không tìm thấy nội dung');
   end if;
   v_weight := case when p.created_at > now() - interval '7 days' then 0

                                  when p.trust_level = 0 then 1 else least(p.trust_level + 1, 3) end;
   begin

       insert into public.reports (reporter_id, target_type, target_id, reason, detail, weight)
       values (p_actor, p_target_type, p_target, p_reason, p_detail, v_weight) returning id into v;
   exception when unique_violation then perform private.raise('PT409', 'Bạn đã báo cáo nội dung này');
   end;
   return v;
end $$;

-- Khóa tài khoản (L8): QT không giới hạn; KD tối đa 7 ngày và không khóa được KD/QT.
create or replace function api.ban_user(p_actor uuid, p_user uuid, p_until timestamptz, p_reason text)
returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_staff(p_actor);
   if private.is_staff(p_user) and not private.has_role(p_actor, 'admin') then

       perform private.raise('PT403', 'Không thểkhóa KD/QT');
   end if;
   if not private.has_role(p_actor, 'admin') and (p_until is null or p_until > now() + interval '7 days')
then

       perform private.raise('PT403', 'Kiểm duyệt viên chỉ khóa tối đa 7 ngày');
   end if;
   update public.profiles set banned_until = coalesce(p_until, 'infinity') where id = p_user;
   perform private.notify(p_user, 'warning', jsonb_build_object('event', 'banned', 'until', p_until,
'reason', p_reason));
end $$;

-- R9: KD chỉ mở được lệnh khóa trong phạm vi quyền của KD (tối đa 7 ngày, không phải KD/QT).
create or replace function api.unban_user(p_actor uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as
$$
declare v_until timestamptz;
begin

   perform private.set_actor(p_actor);
   perform private.assert_staff(p_actor);
   select banned_until into v_until from public.profiles where id = p_user;
   if not private.has_role(p_actor, 'admin')

         and (private.is_staff(p_user) or v_until > now() + interval '7 days') then
       perform private.raise('PT403', 'Chỉ quản trị viên mở được lệnh khóa này');
   end if;
   update public.profiles set banned_until = null where id = p_user;
   insert into private.audit_log (actor_id, action, table_name, row_id, old_data)
   values (p_actor, 'UNBAN', 'profiles', p_user::text, jsonb_build_object('banned_until', v_until));
end $$;

-- R9: KD hạn chế bình luận tối đa 30 ngày, không áp lên KD/QT.
create or replace function api.mute_user(p_actor uuid, p_user uuid, p_until timestamptz, p_reason text)
returns void
language plpgsql security definer set search_path = '' as

$$ begin
   perform private.set_actor(p_actor);
   perform private.assert_staff(p_actor);
   if not private.has_role(p_actor, 'admin') then
       if private.is_staff(p_user) then perform private.raise('PT403', 'Không thểhạn chếKD/QT'); end if;
       if p_until is null or p_until > now() + interval '30 days' then
          perform private.raise('PT403', 'Kiểm duyệt viên chỉ hạn chếtối đa 30 ngày');
       end if;
   end if;
   update public.profiles set muted_until = p_until where id = p_user;
   insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
   values (p_actor, 'MUTE', 'profiles', p_user::text, jsonb_build_object('until', p_until, 'reason',

p_reason));
   perform private.notify(p_user, 'warning', jsonb_build_object('event', 'muted', 'until', p_until,

'reason', p_reason));
end $$;

create or replace function api.warn_user(p_actor uuid, p_user uuid, p_message text) returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_staff(p_actor);
   perform private.notify(p_user, 'warning', jsonb_build_object('event', 'warning', 'message',
left(p_message, 500)), null, null, null, p_actor);
   insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
   values (p_actor, 'WARN', 'profiles', p_user::text, jsonb_build_object('message', p_message));
end $$;

create or replace function api.decide_author_request(p_actor uuid, p_request uuid, p_approve boolean,
p_reason text)
returns void language plpgsql security definer set search_path = '' as
$$
declare r public.author_requests;
begin

   perform private.set_actor(p_actor);
   perform private.assert_admin(p_actor);
   update public.author_requests set status = case when p_approve then 'approved' else 'rejected'
end::public.request_status,

                reviewed_by = p_actor, decision_reason = p_reason, reviewed_at = now()
     where id = p_request and status = 'pending' returning * into r;
   if not found then perform private.raise('PT409', 'Yêu cầu đã được xửlý'); end if;
   if p_approve then

       insert into public.user_roles (user_id, role, granted_by) values (r.user_id, 'author', p_actor) on
conflict do nothing;

   end if;
   perform private.notify(r.user_id, 'author_request_result', jsonb_build_object('approved', p_approve,
'reason', p_reason));
end $$;

-- Yêu cầu gỡ nội dung vi phạm bản quyền, không cần tài khoản (M1). Máy chủ kiểm tra Turnstile
trước.
create or replace function api.create_takedown(p_name text, p_email text, p_url text, p_novel uuid,

   p_description text, p_sworn boolean) returns uuid
language plpgsql security definer set search_path = '' as
$$
declare v uuid;
begin

   perform private.enforce_rate_limit('takedown:' || lower(p_email), 5, 86400);
   insert into public.takedown_requests (claimant_name, claimant_email, target_url, novel_id,
description, sworn)
   values (p_name, p_email, p_url, p_novel, p_description, p_sworn) returning id into v;
   if p_novel is not null and exists (select 1 from public.novels where id = p_novel and deleted_at is
null) then

       perform private.enqueue('novel', p_novel, 'report', null, 9, jsonb_build_object('takedownId', v));
-- R1

   end if;
   return v;
end $$;

-- R8: KD xác định truyện (p_novel) nếu người gửi không chọn; gỡ truyện đi qua hàng chờ để có mã
quyết định,
-- chủ truyện kháng nghị được như mọi quyết định từ chối khác.
create or replace function api.handle_takedown(p_actor uuid, p_request uuid, p_remove boolean, p_note
text,

   p_novel uuid default null) returns void
language plpgsql security definer set search_path = '' as
$$
declare t public.takedown_requests; q public.moderation_queue; v_q uuid;
begin

   perform private.set_actor(p_actor);
   perform private.assert_staff(p_actor);
   update public.takedown_requests set status = case when p_remove then 'resolved' else 'dismissed'

end::public.report_status,
                handled_by = p_actor, handled_at = now(), resolution_note = p_note, novel_id =

coalesce(p_novel, novel_id)
     where id = p_request and status = 'open' returning * into t;

   if not found then perform private.raise('PT409', 'Yêu cầu đã được xửlý'); end if;
   if p_remove and t.novel_id is not null then

       if coalesce(trim(p_note), '') = '' then perform private.raise('PT400', 'Cần ghi lý do'); end if;
       v_q := private.enqueue('novel', t.novel_id, 'report', null, 9, jsonb_build_object('takedownId',
t.id));
       select * into q from public.moderation_queue where id = v_q;
       perform private.apply_decision(q, false, p_note, p_actor, jsonb_build_object('event', 'takedown'));
   end if;
   insert into private.audit_log (actor_id, action, table_name, row_id, new_data)
   values (p_actor, 'TAKEDOWN', 'takedown_requests', p_request::text, jsonb_build_object('remove',
p_remove, 'note', p_note));
end $$;

create or replace function api.create_announcement(p_actor uuid, p_title text, p_body text,
   p_level public.announcement_level, p_starts timestamptz, p_ends timestamptz) returns uuid

language plpgsql security definer set search_path = '' as
$$
declare v uuid;
begin

   perform private.set_actor(p_actor);
   perform private.assert_admin(p_actor);
   insert into public.announcements (title, body, level, starts_at, ends_at, created_by)
   values (p_title, p_body, coalesce(p_level, 'info'), coalesce(p_starts, now()), p_ends, p_actor)
returning id into v;
   return v;
end $$;

create or replace function api.set_config(p_actor uuid, p_key text, p_value jsonb, p_is_public boolean)
returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_admin(p_actor);
   insert into public.app_config (key, value, is_public, updated_by) values (p_key, p_value,
coalesce(p_is_public, false), p_actor)
   on conflict (key) do update set value = excluded.value, is_public = excluded.is_public,

                                                              updated_by = excluded.updated_by, updated_at = now();
end $$;

create or replace function api.set_featured(p_actor uuid, p_novel uuid, p_until timestamptz) returns

void

language plpgsql security definer set search_path = '' as

$$ begin

perform private.set_actor(p_actor);

perform private.assert_admin(p_actor);

update public.novels set featured_until = p_until where id = p_novel;  -- M10

end $$;

create or replace function api.set_role(p_actor uuid, p_user uuid, p_role public.app_role, p_grant
boolean) returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_admin(p_actor);
   if p_grant then

       insert into public.user_roles (user_id, role, granted_by) values (p_user, p_role, p_actor) on
conflict do nothing;

   else
       if p_role = 'reader' then perform private.raise('PT400', 'Không thểgỡ vai trò người đọc'); end if;
       delete from public.user_roles where user_id = p_user and role = p_role;

   end if;
end $$;

-- =====================================================================
-- 4. Dịch AI
-- =====================================================================
-- Thứ tự (C7): (1) bản dịch hợp lệ? (2) giành khóa processing (3) tần suất + hạn mức trong cùng giao
dịch.
-- Trả: {status: cached|busy|started|resumed, translationId, nextIndex, stale}
create or replace function api.start_translation(p_actor uuid, p_chapter uuid, p_total_paragraphs int,

   p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as
$$
declare

   c public.chapters; n public.novels; t public.chapter_translations; v_fp text; v_id uuid;
   v_lease interval := make_interval(secs => private.config_int('ai.translate_lease_seconds', 120));
begin
   perform private.set_actor(p_actor);

perform private.assert_active(p_actor);

select * into c from public.chapters where id = p_chapter and deleted_at is null;

if not found then perform private.raise('PT404', 'Không tìm thấy chương'); end if;

select * into n from public.novels where id = c.novel_id;

if n.source_lang = 'vi' then perform private.raise('PT400', 'Truyện tiếng Việt không cần dịch'); end

if;      -- C9

if not ((c.moderation_status = 'approved' and private.novel_public(n.id))

         or n.uploader_id = p_actor or private.is_staff(p_actor)) then

     perform private.raise('PT404', 'Không tìm thấy chương');

end if;

v_fp := private.glossary_fingerprint(n.id);

   -- (1) Bản chính cùng nội dung gốc: dùng lại bất kể phiên bản thuật ngữ (C4)
   select * into t from public.chapter_translations

     where chapter_id = p_chapter and is_canonical and source_hash = c.content_hash;
   if found and not p_force then

       return jsonb_build_object('status', 'cached', 'translationId', t.id, 'stale', t.glossary_fingerprint
<> v_fp);

   end if;
   if p_force then

       if n.uploader_id <> p_actor and not private.is_staff(p_actor) then
          perform private.raise('PT403', 'Chỉ chủ truyện hoặc KD được yêu cầu dịch lại');

       end if;
       perform private.enforce_rate_limit('retranslate:' || p_actor,
private.config_int('rate.retranslate_per_day', 50), 86400);
   end if;

   -- (2) Đang có bản processing
   select * into t from public.chapter_translations where chapter_id = p_chapter and status =
'processing' for update;
   if found then

       if t.lease_until > now() then
          return jsonb_build_object('status', 'busy', 'translationId', t.id,
                                                          'retryAfter', ceil(extract(epoch from t.lease_until - now())));

       end if;
       -- Khóa quá hạn: tiếp quản, không trừ hạn mức thêm (C6, C7)
       update public.chapter_translations set lease_until = now() + v_lease where id = t.id;
       return jsonb_build_object('status', 'resumed', 'translationId', t.id,

          'nextIndex', (select coalesce(min(i), t.total_paragraphs) from generate_series(0,
t.total_paragraphs - 1) i

                                    where not t.paragraphs ? i::text));
   end if;

   perform private.enforce_rate_limit('translate:' || p_actor, 10, 60);
   -- Bản failed cùng nội dung gốc: dịch tiếp trên cùng dòng (4.5), không trừ thêm
   select * into t from public.chapter_translations

     where chapter_id = p_chapter and status = 'failed' and source_hash = c.content_hash and not p_force
     order by created_at desc limit 1 for update;
   if found then

       update public.chapter_translations set status = 'processing', lease_until = now() + v_lease where id
= t.id;

       return jsonb_build_object('status', 'resumed', 'translationId', t.id,
          'nextIndex', (select coalesce(min(i), t.total_paragraphs) from generate_series(0,

t.total_paragraphs - 1) i
                                    where not t.paragraphs ? i::text));

   end if;

   begin
       insert into public.chapter_translations (chapter_id, source_hash, glossary_fingerprint,

total_paragraphs,
                                                                                  requested_by, lease_until)

       values (p_chapter, c.content_hash, v_fp, p_total_paragraphs, p_actor, now() + v_lease)
       returning id into v_id;
   exception when unique_violation then
       return jsonb_build_object('status', 'busy', 'retryAfter', 10);
   end;
   -- (3) Hạn mức theo ký tự, một lần cho mỗi người / chương / ngày (L16)
   if not private.charge_translation_quota(p_actor, p_chapter, c.char_count, v_id) then
       perform private.raise('PT429', 'Đã hết hạn mức dịch hôm nay (làm mới lúc 00:00 giờ Việt Nam)');
   end if;
   return jsonb_build_object('status', 'started', 'translationId', v_id, 'nextIndex', 0);
end $$;

-- Lưu một khối đoạn đã dịch; khóa theo chỉ số đoạn bản gốc (C8). Đủ đoạn thì hoàn tất và đổi
bản chính (C5).
create or replace function api.save_translation_chunk(p_actor uuid, p_translation uuid, p_paragraphs
jsonb,

   p_title text, p_provider public.ai_provider, p_model text) returns jsonb
language plpgsql security definer set search_path = '' as
$$
declare t public.chapter_translations; v_done int; v_next int;
begin

   perform private.set_actor(p_actor);
   select * into t from public.chapter_translations where id = p_translation for update;
   if not found or t.status <> 'processing' then perform private.raise('PT409', 'Bản dịch không ở trạng
thái đang dịch'); end if;
   if exists (select 1 from jsonb_object_keys(p_paragraphs) k

                       where k !~ '^[0-9]+$' or k::int >= t.total_paragraphs) then
       perform private.raise('PT400', 'Chỉ sốđoạn không hợp lệ');
   end if;
   update public.chapter_translations set
       paragraphs = paragraphs || p_paragraphs, title = coalesce(p_title, title),
       provider = coalesce(p_provider, provider), model = coalesce(p_model, model),
       lease_until = now() + make_interval(secs => private.config_int('ai.translate_lease_seconds', 120))
   where id = p_translation returning * into t;
   select count(*) into v_done from jsonb_object_keys(t.paragraphs);
   if v_done >= t.total_paragraphs then
       perform private.promote_translation(p_translation);
       return jsonb_build_object('status', 'done', 'translationId', p_translation);
   end if;
   select min(i) into v_next from generate_series(0, t.total_paragraphs - 1) i where not t.paragraphs ?
i::text;
   return jsonb_build_object('status', 'partial', 'translationId', p_translation, 'nextIndex', v_next);
end $$;

create or replace function private.promote_translation(p_translation uuid) returns void
language plpgsql security definer set search_path = '' as
$$
declare v_chapter uuid;
begin

   select chapter_id into v_chapter from public.chapter_translations where id = p_translation;
   -- Gỡ bản chính cũ TRƯỚC khi đặt bản mới (tránh vi phạm unique một phần)
   update public.chapter_translations set is_canonical = false, status = 'superseded'

     where chapter_id = v_chapter and is_canonical and id <> p_translation;
   update public.chapter_translations set status = 'done', is_canonical = true, lease_until = null,
completed_at = now()

     where id = p_translation;
end $$;

-- Mọi nhà cung cấp đều lỗi: chuyển failed; chưa có đoạn nào thì hoàn hạn mức (C7).
create or replace function api.fail_translation(p_translation uuid) returns void
language plpgsql security definer set search_path = '' as
$$
declare t public.chapter_translations;
begin

   update public.chapter_translations set status = 'failed', lease_until = null
     where id = p_translation and status = 'processing' returning * into t;

   if found and t.paragraphs = '{}'::jsonb then perform private.refund_translation_quota(p_translation);
end if;
end $$;

-- Chủ truyện/KD sửa tay một đoạn dịch (L9); đóng các phản hồi của đoạn đó.
create or replace function api.edit_translation_paragraph(p_actor uuid, p_translation uuid, p_index int,
p_text text)
returns void language plpgsql security definer set search_path = '' as
$$
declare t public.chapter_translations; v_check text;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select * into t from public.chapter_translations where id = p_translation and status = 'done';
   if not found then perform private.raise('PT404', 'Không tìm thấy bản dịch'); end if;
   perform private.assert_author_of(p_actor, private.chapter_novel(t.chapter_id));
   if p_index < 0 or p_index >= t.total_paragraphs then perform private.raise('PT400', 'Chỉ sốđoạn không
hợp lệ'); end if;
   -- R2: bản dịch công khai ngay, nên sửa tay phải qua cùng luật với nội dung người dùng
   perform private.enforce_rate_limit('tedit:' || p_actor, 200, 3600);
   p_text := normalize(trim(p_text), NFC);
   if coalesce(char_length(p_text), 0) not between 1 and 5000 then

       perform private.raise('PT400', 'Đoạn dịch phải từ 1 đến 5.000 ký tự');
   end if;
   v_check := private.check_banned_terms(p_text);
   if v_check = 'block' then perform private.raise('PT422', 'Đoạn dịch chứa từ ngữ bị cấm'); end if;
   if private.contains_link(p_text) or p_text ~ '<[a-zA-Z/!]' then

       perform private.raise('PT422', 'Đoạn dịch không được chứa liên kết hoặc thẻ HTML');
   end if;
   update public.chapter_translations

         set paragraphs = jsonb_set(paragraphs, array[p_index::text], to_jsonb(p_text))
     where id = p_translation;
   insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
   values (p_actor, 'EDIT_TRANSLATION', 'chapter_translations', p_translation::text,

                  jsonb_build_object('index', p_index, 'text', t.paragraphs -> p_index::text),
                  jsonb_build_object('index', p_index, 'text', p_text));
   if v_check = 'review' then

       perform private.enqueue('chapter', t.chapter_id, 'ai_flag', null, 5,
          jsonb_build_object('translationEdit', jsonb_build_object('translationId', p_translation, 'index',

p_index)));
   end if;
   update public.translation_feedback set status = 'resolved', handled_by = p_actor, handled_at = now()
     where translation_id = p_translation and paragraph_index = p_index and status = 'open';

end $$;

create or replace function api.create_translation_feedback(p_actor uuid, p_translation uuid, p_index

int, p_message text)

returns uuid language plpgsql security definer set search_path = '' as

$$

declare v uuid;

begin

perform private.set_actor(p_actor);

perform private.assert_active(p_actor);

perform private.enforce_rate_limit('tfeedback:' || p_actor, 20, 3600);

    if not exists (select 1 from public.chapter_translations t join public.chapters c on c.id =

t.chapter_id

                 where t.id = p_translation and t.status = 'done' and c.moderation_status = 'approved'

                 and c.deleted_at is null and private.novel_public(c.novel_id)

                 and p_index between 0 and t.total_paragraphs - 1) then

    perform private.raise('PT404', 'Không tìm thấy đoạn dịch');                                  -- R19

    end if;

    insert into public.translation_feedback (translation_id, user_id, paragraph_index, message)

    values (p_translation, p_actor, p_index, p_message) returning id into v;

    return v;

end $$;

create or replace function api.resolve_translation_feedback(p_actor uuid, p_feedback uuid, p_status
public.feedback_status)
returns void language plpgsql security definer set search_path = '' as
$$
declare v_novel uuid;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select c.novel_id into v_novel from public.translation_feedback f

       join public.chapter_translations t on t.id = f.translation_id join public.chapters c on c.id =
t.chapter_id

     where f.id = p_feedback;
   perform private.assert_author_of(p_actor, v_novel);
   update public.translation_feedback set status = p_status, handled_by = p_actor, handled_at = now()
where id = p_feedback;
end $$;

-- =====================================================================
-- 5. Thuật ngữ
-- =====================================================================
create or replace function private.can_manage_glossary(p_actor uuid, p_glossary uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select private.is_staff(p_actor) or exists (select 1 from public.glossaries g join public.novels n on
n.id = g.novel_id

                                                                                   where g.id = p_glossary and n.uploader_id = p_actor) $$;

-- Thành viên chỉ đề xuất vào bảng cấp truyện; chủ truyện/KD thêm là duyệt luôn (T7: không qua
hàng chờ KD).
create or replace function api.propose_term(p_actor uuid, p_glossary uuid, p_source text, p_target text,

   p_type public.term_type, p_note text, p_replaces uuid default null) returns uuid
language plpgsql security definer set search_path = '' as
$$
declare g public.glossaries; v uuid; v_manage boolean;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select * into g from public.glossaries where id = p_glossary;
   if not found then perform private.raise('PT404', 'Không tìm thấy bảng thuật ngữ'); end if;
   v_manage := private.can_manage_glossary(p_actor, p_glossary);
   if g.scope <> 'novel' and not v_manage then perform private.raise('PT403', 'Chỉ KD/QT quản lý thuật
ngữ dùng chung'); end if;
   if not v_manage then

       perform private.enforce_rate_limit('term:' || p_actor, 20, 3600);
       if private.check_banned_terms(p_target || ' ' || coalesce(p_note, '')) = 'block' then

          perform private.raise('PT422', 'Nội dung không phù hợp');
       end if;
   end if;
   insert into public.glossary_terms (glossary_id, source_term, target_term, term_type, note,
replaces_term_id, proposed_by)
   values (p_glossary, normalize(trim(p_source), NFC), normalize(trim(p_target), NFC), coalesce(p_type,
'other'), p_note,

                  p_replaces, p_actor)
   returning id into v;

   if v_manage then perform api.decide_term(p_actor, v, true); end if;
   return v;
end $$;

-- Duyệt: bản cũ cùng thuật ngữ gốc chuyển superseded trong cùng giao dịch (4.7).
create or replace function api.decide_term(p_actor uuid, p_term uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as
$$
declare t public.glossary_terms;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select * into t from public.glossary_terms where id = p_term for update;
   if not found or t.status <> 'proposed' then perform private.raise('PT409', 'Đềxuất đã được xửlý');
end if;
   if not private.can_manage_glossary(p_actor, t.glossary_id) then perform private.raise('PT403', 'Không
có quyền duyệt'); end if;
   if p_approve then

       update public.glossary_terms set status = 'superseded', decided_at = now()
         where glossary_id = t.glossary_id and status = 'approved'
            and (id = t.replaces_term_id or lower(source_term) = lower(t.source_term));

   end if;
   update public.glossary_terms set status = case when p_approve then 'approved' else 'rejected'
end::public.term_status,

                decided_by = p_actor, decided_at = now() where id = p_term;
end $$;

create or replace function api.delete_term(p_actor uuid, p_term uuid) returns void
language plpgsql security definer set search_path = '' as
$$
declare t public.glossary_terms;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select * into t from public.glossary_terms where id = p_term;
   if not found then return; end if;
   if not private.can_manage_glossary(p_actor, t.glossary_id) and not (t.proposed_by = p_actor and
t.status = 'proposed') then

       perform private.raise('PT403', 'Không có quyền xóa');
   end if;
   delete from public.glossary_terms where id = p_term;
end $$;

-- =====================================================================
-- 6. Đọc truyện: tiến độ, yêu thích, dấu trang, đánh giá, lượt xem
-- =====================================================================
-- L13: client_ts bị kẹp tối đa now() + 1 phút; so sánh theo client_ts, updated_at là giờ máy chủ.
create or replace function api.save_progress(p_actor uuid, p_chapter uuid, p_paragraph int, p_percent
real,

   p_client_ts timestamptz) returns boolean
language plpgsql security definer set search_path = '' as
$$
declare v_novel uuid; v_ts timestamptz := least(p_client_ts, now() + interval '1 minute'); v_rows int;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select novel_id into v_novel from public.chapters where id = p_chapter and moderation_status =
'approved' and deleted_at is null;
   if v_novel is null or not private.novel_public(v_novel) then perform private.raise('PT404', 'Không tìm
thấy chương'); end if;
   insert into public.reading_progress as r (user_id, novel_id, chapter_id, paragraph_index, percent,
client_ts)
   values (p_actor, v_novel, p_chapter, greatest(p_paragraph, 0), least(greatest(p_percent, 0), 1), v_ts)
   on conflict (user_id, novel_id) do update set chapter_id = excluded.chapter_id, paragraph_index =
excluded.paragraph_index,

         percent = excluded.percent, client_ts = excluded.client_ts, updated_at = now()
   where r.client_ts < excluded.client_ts;
   get diagnostics v_rows = row_count;
   return v_rows > 0;
end $$;

create or replace function api.delete_progress(p_actor uuid, p_novel uuid) returns void
language sql security definer set search_path = '' as
$$ delete from public.reading_progress where user_id = p_actor and novel_id = p_novel $$;

create or replace function api.set_favorite(p_actor uuid, p_novel uuid, p_on boolean, p_notify boolean
default true)
returns void language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   if p_on then

       if not private.novel_public(p_novel) then perform private.raise('PT404', 'Không tìm thấy truyện');
end if; -- 4.9

       insert into public.favorites (user_id, novel_id, notify_new_chapter) values (p_actor, p_novel,
coalesce(p_notify, true))

       on conflict (user_id, novel_id) do update set notify_new_chapter = excluded.notify_new_chapter;
   else

       delete from public.favorites where user_id = p_actor and novel_id = p_novel;
   end if;
end $$;

create or replace function api.add_bookmark(p_actor uuid, p_chapter uuid, p_paragraph int, p_excerpt
text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as
$$
declare v_novel uuid; v uuid;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select novel_id into v_novel from public.chapters where id = p_chapter and moderation_status =
'approved' and deleted_at is null;
   if v_novel is null or not private.novel_public(v_novel) then perform private.raise('PT404', 'Không tìm
thấy chương'); end if; -- R22
   insert into public.bookmarks (user_id, novel_id, chapter_id, paragraph_index, excerpt, note)
   values (p_actor, v_novel, p_chapter, p_paragraph, left(p_excerpt, 80), p_note) returning id into v;
   return v;
end $$;

create or replace function api.delete_bookmark(p_actor uuid, p_bookmark uuid) returns void
language sql security definer set search_path = '' as
$$ delete from public.bookmarks where id = p_bookmark and user_id = p_actor $$;

create or replace function api.rate_novel(p_actor uuid, p_novel uuid, p_score int, p_review text)

returns void

language plpgsql security definer set search_path = '' as

$$

declare p public.profiles; v_check text; v_id uuid; v_prev public.moderation_status; v_status

public.moderation_status;

begin

perform private.set_actor(p_actor);

p := private.assert_active(p_actor);

    if p_review is not null and p.muted_until > now() then

     perform private.raise('PT403', 'Bạn đang bị hạn chếviết bình luận, nhận xét');            -- R6

    end if;

    if not private.novel_public(p_novel) then perform private.raise('PT404', 'Không tìm thấy truyện'); end

if;

    if private.owns_novel(p_actor, p_novel) then perform private.raise('PT403', 'Không tự đánh giá truyện

của mình'); end if;

perform private.enforce_rate_limit('rating:' || p_actor, 20, 3600);

p_review := nullif(normalize(trim(p_review), NFC), '');

v_check := private.check_banned_terms(p_review);

    if v_check = 'block' then perform private.raise('PT422', 'Nhận xét chứa từ ngữ bị cấm'); end if;

    if p.trust_level = 0 and private.contains_link(p_review) then

     perform private.raise('PT422', 'Tài khoản mới chưa được gửi liên kết');

    end if;

    select moderation_status into v_prev from public.novel_ratings where user_id = p_actor and novel_id =

p_novel;

    -- R6: đánh giá đã bị từ chối hoặc đang chờ thì bản gửi lại phải chờ duyệt, không tự công khai

v_status := case when v_check = 'review' or v_prev in ('rejected','pending','flagged') then 'pending'

else 'approved' end;

    insert into public.novel_ratings (user_id, novel_id, score, review, moderation_status)

    values (p_actor, p_novel, p_score, p_review, v_status)

    on conflict (user_id, novel_id) do update set score = excluded.score, review = excluded.review,

     moderation_status = excluded.moderation_status

    returning id into v_id;

    if v_status = 'pending' then

     perform private.enqueue('rating', v_id, 'ai_flag', null, case when v_prev = 'rejected' then 5 else 3

end);

    end if;

end $$;

create or replace function api.delete_rating(p_actor uuid, p_novel uuid) returns void
language sql security definer set search_path = '' as
$$ delete from public.novel_ratings where user_id = p_actor and novel_id = p_novel $$;

-- Lượt xem: 1 lần / người xem / truyện / ngày (p_viewer_key = id người dùng hoặc băm IP + UA do máy
chủ tạo).
create or replace function api.record_view(p_novel uuid, p_viewer_key text) returns boolean
language plpgsql security definer set search_path = '' as
$$ begin

   if not private.check_rate_limit('view:' || p_novel || ':' || p_viewer_key, 1, 86400) then return
false; end if;

   update public.novel_stats set view_count = view_count + 1 where novel_id = p_novel;

   insert into public.novel_daily_stats as d (novel_id, day, views) values (p_novel, private.vn_today(),
1)

   on conflict (novel_id, day) do update set views = d.views + 1;
   return true;
end $$;

-- =====================================================================

-- 7. Bình luận, biểu cảm, thông báo

-- =====================================================================

create or replace function api.create_comment(p_actor uuid, p_novel uuid, p_chapter uuid, p_parent uuid,

p_body text,

p_gif jsonb, p_sticker int, p_spoiler boolean, p_idempotency_key text) returns jsonb

language plpgsql security definer set search_path = '' as

$$

declare p public.profiles; v_resp jsonb; v_check text; v_status public.moderation_status := 'approved';

v_id uuid;

begin

perform private.set_actor(p_actor);

    if p_idempotency_key is not null then

     select response into v_resp from private.idempotency_keys where user_id = p_actor and key =

p_idempotency_key;

     if found then return v_resp; end if;

    end if;

p := private.assert_active(p_actor);

    if p.muted_until > now() then perform private.raise('PT403', 'Bạn đang bị hạn chếbình luận'); end if;

perform private.enforce_rate_limit('comment:' || p_actor,

private.config_int('rate.comment_per_minute', 5), 60);

perform private.enforce_rate_limit('comment_day:' || p_actor,

private.config_int('rate.comment_per_day', 100), 86400); -- R15

    if not private.novel_public(p_novel) then perform private.raise('PT404', 'Không tìm thấy truyện'); end

if;

    if p_chapter is not null and not exists (select 1 from public.chapters where id = p_chapter and

novel_id = p_novel

                                           and moderation_status = 'approved' and deleted_at is null)

then

     perform private.raise('PT404', 'Không tìm thấy chương');                                      -- L20

    end if;

    if p_sticker is not null and not exists (select 1 from public.stickers where id = p_sticker and

is_active) then

     perform private.raise('PT400', 'Nhãn dán không hợp lệ');

    end if;

p_body := nullif(normalize(trim(p_body), NFC), '');

v_check := private.check_banned_terms(p_body);

    if v_check = 'block' then perform private.raise('PT422', 'Bình luận chứa từ ngữ bị cấm'); end if;

    if p.trust_level = 0 and private.contains_link(p_body) then

     perform private.raise('PT422', 'Tài khoản mới chưa được gửi liên kết');

    end if;

    if v_check = 'review' then v_status := 'pending'; end if;

    insert into public.comments (novel_id, chapter_id, parent_id, user_id, body, gif, sticker_id,

is_spoiler, moderation_status)

    values (p_novel, p_chapter, p_parent, p_actor, p_body, p_gif, p_sticker, coalesce(p_spoiler, false),

v_status)

    returning id into v_id;

    if v_status = 'pending' then perform private.enqueue('comment', v_id, 'ai_flag', null, 3); end if;

v_resp := jsonb_build_object('id', v_id, 'moderationStatus', v_status);

    if p_idempotency_key is not null then

     insert into private.idempotency_keys (user_id, key, response) values (p_actor, p_idempotency_key,

v_resp);

    end if;

    return v_resp;

end $$;

-- Sửa trong 15 phút, chạy lại bộ lọc (T11).
create or replace function api.edit_comment(p_actor uuid, p_comment uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as
$$
declare p public.profiles; c public.comments; v_check text;
begin

   perform private.set_actor(p_actor);
   p := private.assert_active(p_actor);
   -- R5: sửa bình luận chạy đủ các luật như khi tạo
   if p.muted_until > now() then perform private.raise('PT403', 'Bạn đang bị hạn chếbình luận'); end if;
   perform private.enforce_rate_limit('comment_edit:' || p_actor, 10, 60);
   select * into c from public.comments where id = p_comment and user_id = p_actor and deleted_at is null
for update;
   if not found then perform private.raise('PT404', 'Không tìm thấy bình luận'); end if;
   if c.created_at < now() - interval '15 minutes' then perform private.raise('PT409', 'Chỉ sửa được
trong 15 phút'); end if;
   p_body := nullif(normalize(trim(p_body), NFC), '');
   v_check := private.check_banned_terms(p_body);
   if v_check = 'block' then perform private.raise('PT422', 'Bình luận chứa từ ngữ bị cấm'); end if;
   if p.trust_level = 0 and private.contains_link(p_body) then

       perform private.raise('PT422', 'Tài khoản mới chưa được gửi liên kết');
   end if;
   update public.comments set body = p_body, edited_at = now() where id = p_comment;
   if v_check = 'review' then

       update public.comments set moderation_status = 'pending' where id = p_comment;
       perform private.enqueue('comment', p_comment, 'ai_flag', null, 3);
   end if;
   return jsonb_build_object('id', p_comment, 'moderationStatus', case when v_check = 'review' then
'pending' else c.moderation_status::text end);
end $$;

-- Xóa: chưa có trả lời -> xóa cứng; có trả lời -> xóa mềm, giữ chỗ "Bình luận đã bị xóa" (4.6).
create or replace function api.delete_comment(p_actor uuid, p_comment uuid) returns void
language plpgsql security definer set search_path = '' as
$$
declare c public.comments;
begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   select * into c from public.comments where id = p_comment for update;
   if not found then return; end if;
   if c.user_id is distinct from p_actor and not private.owns_novel(p_actor, c.novel_id) and not
private.is_staff(p_actor) then

       perform private.raise('PT403', 'Không có quyền xóa');
   end if;
   if c.reply_count = 0 then

       delete from public.comments where id = p_comment;
   else

       update public.comments set deleted_at = now(), body = null, gif = null, sticker_id = null where id =
p_comment;

   end if;
end $$;

-- Thả, đổi, bỏ biểu cảm; chỉ với bình luận đang hiển thị (sửa lỗi T6).
create or replace function api.set_reaction(p_actor uuid, p_comment uuid, p_reaction
public.reaction_type) returns void
language plpgsql security definer set search_path = '' as
$$ begin

   perform private.set_actor(p_actor);
   perform private.assert_active(p_actor);
   if p_reaction is null then

       delete from public.comment_reactions where comment_id = p_comment and user_id = p_actor;
       return;
   end if;
   perform private.enforce_rate_limit('reaction:' || p_actor, 30, 60);
   if not exists (select 1 from public.comments where id = p_comment and deleted_at is null and
moderation_status = 'approved') then
       perform private.raise('PT404', 'Không tìm thấy bình luận');
   end if;
   insert into public.comment_reactions (comment_id, user_id, reaction) values (p_comment, p_actor,
p_reaction)
   on conflict (comment_id, user_id) do update set reaction = excluded.reaction
   where public.comment_reactions.reaction <> excluded.reaction;
end $$;

create or replace function api.mark_notifications_read(p_actor uuid, p_ids bigint[]) returns int
language plpgsql security definer set search_path = '' as
$$
declare v int;
begin

   update public.notifications set read_at = now()
     where user_id = p_actor and read_at is null and (p_ids is null or id = any (p_ids));

   get diagnostics v = row_count;
   return v;
end $$;

-- =====================================================================
-- 8. Hàm đọc công khai (schema public, SECURITY INVOKER: RLS vẫn áp dụng)
-- =====================================================================
-- Tìm kiếm, lọc, sắp xếp, phân trang con trỏ (sort_value, id).
create or replace function public.search_novels(

   p_q text default null, p_genres smallint[] default null, p_status public.novel_status default null,
   p_lang public.lang default null, p_vi_only boolean default false, p_min_chapters int default 0,
   p_author text default null, p_sort text default 'updated',
   p_after_value double precision default null, p_after_id uuid default null, p_limit int default 20)
returns table (id uuid, slug text, title text, title_original text, cover_path text, status
public.novel_status,
   source_lang public.lang, is_mature boolean, chapter_count int, translated_chapter_count int,
favorite_count int,
   rating_avg numeric, latest_chapter_at timestamptz, sort_value double precision)
language sql stable security invoker set search_path = '' as
$$

with q as (

     select n.id, n.slug, n.title, n.title_original, n.cover_path, n.status, n.source_lang, n.is_mature,

     s.chapter_count, s.translated_chapter_count, s.favorite_count,

     case when s.rating_count > 0 then round(s.rating_sum::numeric / s.rating_count, 2) end

rating_avg,

     s.latest_chapter_at,

     case p_sort

             when 'new'        then extract(epoch from n.published_at)

             when 'favorites' then s.favorite_count::double precision

             when 'views'      then s.views_7d::double precision

             when 'rating' then case when s.rating_count >= 10 then s.rating_sum::double precision /

s.rating_count else 0 end

             when 'relevance' then ts_rank(n.search_vector, websearch_to_tsquery('simple',

extensions.unaccent(coalesce(left(p_q, 200), ''))))

             else extract(epoch from coalesce(s.latest_chapter_at, n.published_at))

     end as sort_value

     from public.novels n join public.novel_stats s on s.novel_id = n.id

     -- R13: cắt truy vấn 200 ký tự; thoát ký tự đại diện của ILIKE trong tên tác giả

     where (p_q is null or n.search_vector @@ websearch_to_tsquery('simple',

extensions.unaccent(left(p_q, 200)))

     or n.title_original operator(extensions.%) left(p_q, 200))

     and (p_genres is null or exists (select 1 from public.novel_genres g where g.novel_id = n.id and

g.genre_id = any (p_genres)))

     and (p_status is null or n.status = p_status)

     and (p_lang is null or n.source_lang = p_lang)

     and (not p_vi_only or n.source_lang = 'vi' or s.translated_chapter_count > 0)

     and s.chapter_count >= coalesce(p_min_chapters, 0)

     and (p_author is null or n.author_name ilike replace(replace(replace(left(p_author, 200), '\',

'\\'), '%', '\%'), '_', '\_'))

     and n.moderation_status = 'approved' and n.deleted_at is null and not n.author_hidden)

select * from q

where p_after_value is null or (q.sort_value, q.id) < (p_after_value, p_after_id)

order by q.sort_value desc nulls last, q.id desc

limit least(greatest(coalesce(p_limit, 20), 1), 100)

$$;

-- Chương theo slug truyện và số chương, kèm bản dịch chính và chương trước, sau trong một lượt.
create or replace function public.get_chapter_with_nav(p_slug text, p_number int) returns jsonb
language sql stable security invoker set search_path = '' as
$$

   select jsonb_build_object(
       'chapter', jsonb_build_object('id', c.id, 'novelId', c.novel_id, 'number', c.number, 'label',

c.label, 'volume', c.volume,
                           'title', c.title, 'content', c.content, 'charCount', c.char_count, 'moderationStatus',

c.moderation_status),
       'translation', (select jsonb_build_object('id', t.id, 'title', t.title, 'paragraphs', t.paragraphs,
                                        'totalParagraphs', t.total_paragraphs, 'status', t.status, 'provider', t.provider,
                                        'glossaryFingerprint', t.glossary_fingerprint)
                                    from public.chapter_translations t where t.chapter_id = c.id and t.status <>

'superseded'
                                    order by t.is_canonical desc, t.created_at desc limit 1),

       'prev', (select max(p.number) from public.chapters p where p.novel_id = c.novel_id and p.number <
c.number

                           and p.moderation_status = 'approved' and p.deleted_at is null),
       'next', (select min(x.number) from public.chapters x where x.novel_id = c.novel_id and x.number >
c.number

                           and x.moderation_status = 'approved' and x.deleted_at is null))
   from public.novels n join public.chapters c on c.novel_id = n.id
   where n.slug = p_slug and c.number = p_number and c.deleted_at is null
$$;
grant execute on function public.search_novels(text, smallint[], public.novel_status, public.lang,
boolean, int, text, text,
   double precision, uuid, int), public.get_chapter_with_nav(text, int) to anon, authenticated,
service_role;

-- ---------------------------------------------------------------------
-- Quyền: chỉ service_role gọi được hàm api
-- ---------------------------------------------------------------------
revoke all on all functions in schema api from public, anon, authenticated;
grant execute on all functions in schema api to service_role;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function

   private.is_staff_session(), private.novel_visible(uuid), private.novel_public(uuid),
   private.owns_novel(uuid, uuid), private.is_staff(uuid)
   to anon, authenticated;

