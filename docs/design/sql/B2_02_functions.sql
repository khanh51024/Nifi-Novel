-- RAW EXTRACT Phụ lục B.2. 02_functions.sql từ docs/Nifi-Novel-Thiet-ke-v6.pdf
-- Dòng dài có thể bị PDF ngắt xuống dòng; đối chiếu PDF trước khi đưa vào supabase/migrations.

Hàm hỗ trợ trong schema private và trigger.

-- =====================================================================
-- Nifi Novel - Migration 0002: hàm tiện ích (private) và trigger
-- Quy ước: hàm SECURITY DEFINER luôn đặt search_path = '' và ghi rõ schema.
-- Mã lỗi: PT4xx (PostgREST chuyển thành HTTP status tương ứng).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Hàm tiện ích
-- ---------------------------------------------------------------------

create or replace function private.vn_today() returns date
language sql stable set search_path = '' as
$$ select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;
comment on function private.vn_today() is 'Ngày hiện tại theo giờ Việt Nam; mọi hạn mức theo ngày làm
mới lúc 00:00 giờ Việt Nam';

-- Người thực hiện: tầng API đặt app.actor_id trong giao dịch; nếu không có thì lấy từ JWT.
create or replace function private.actor() returns uuid
language sql stable set search_path = '' as
$$ select coalesce(nullif(current_setting('app.actor_id', true), '')::uuid, auth.uid()) $$;

create or replace function private.set_actor(p_actor uuid) returns void
language sql volatile set search_path = '' as
$$ select set_config('app.actor_id', coalesce(p_actor::text, ''), true) $$;

create or replace function private.has_role(p_user uuid, p_role public.app_role) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.user_roles where user_id = p_user and role = p_role) $$;

create or replace function private.is_staff(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.user_roles where user_id = p_user and role in
('moderator','admin')) $$;

-- Dùng trong RLS: phải là KD/QT VÀ phiên đã xác thực hai lớp (aal2).
create or replace function private.is_staff_session() returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and private.is_staff((select auth.uid())) $$;

create or replace function private.raise(p_code text, p_message text) returns void
language plpgsql set search_path = '' as
$$ begin raise exception using errcode = p_code, message = p_message; end $$;

-- Tài khoản tồn tại và không bị khóa (C11: kiểm tra ở CSDL, không dựa vào hạn token).
create or replace function private.assert_active(p_user uuid) returns public.profiles
language plpgsql stable security definer set search_path = '' as
$$
declare v public.profiles;
begin

   if p_user is null then perform private.raise('PT401', 'Chưa đăng nhập'); end if;
   select * into v from public.profiles where id = p_user;
   if not found then perform private.raise('PT401', 'Tài khoản không tồn tại'); end if;
   if v.banned_until is not null and v.banned_until > now() then

       perform private.raise('PT403', 'Tài khoản đang bị khóa');
   end if;
   return v;
end $$;

create or replace function private.assert_staff(p_user uuid) returns void
language plpgsql stable security definer set search_path = '' as
$$ begin

   perform private.assert_active(p_user);
   if not private.is_staff(p_user) then perform private.raise('PT403', 'Cần quyền kiểm duyệt'); end if;
end $$;

create or replace function private.assert_admin(p_user uuid) returns void
language plpgsql stable security definer set search_path = '' as
$$ begin

   perform private.assert_active(p_user);
   if not private.has_role(p_user, 'admin') then perform private.raise('PT403', 'Cần quyền quản trị');
end if;
end $$;

create or replace function private.config_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = '' as
$$ select coalesce((select (value #>> '{}')::int from public.app_config where key = p_key), p_default) $
$;

-- Hạn mức theo vai trò: lấy giá trị lớn nhất trong các vai trò của người dùng (T1).
create or replace function private.role_limit(p_user uuid, p_prefix text, p_default int) returns int
language sql stable security definer set search_path = '' as
$$

   select greatest(
       coalesce(max(private.config_int(p_prefix || '.' || r.role::text, p_default)), p_default),
       private.config_int(p_prefix || '.reader', p_default))

   from public.user_roles r where r.user_id = p_user
$$;

-- Giới hạn tần suất theo cửa sổ cố định; trả false khi vượt.
create or replace function private.check_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as
$$
declare

   v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) *
p_window_seconds);

   v_hits int;
begin

   insert into private.rate_limit as r (key, window_start, hits) values (p_key, v_start, 1)
   on conflict (key, window_start) do update set hits = r.hits + 1
   returning hits into v_hits;
   return v_hits <= p_limit;
end $$;

create or replace function private.enforce_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns void language plpgsql security definer set search_path = '' as
$$ begin

   if not private.check_rate_limit(p_key, p_limit, p_window_seconds) then
       perform private.raise('PT429', 'Thao tác quá nhanh, vui lòng thửlại sau');

   end if;
end $$;

create or replace function private.content_hash(p_text text) returns bytea
language sql immutable set search_path = '' as
$$ select extensions.digest(convert_to(coalesce(p_text, ''), 'UTF8'), 'sha256') $$;

-- Bộ lọc từ khóa: trả 'block', 'review' hoặc null.

create or replace function private.check_banned_terms(p_text text) returns text

language sql stable security definer set search_path = '' as

$$

    select case when bool_or(severity = 'block') then 'block' when count(*) > 0 then 'review' end

    from private.banned_terms t

    where p_text is not null and (

      (t.match_type = 'substring' and position(lower(t.term) in lower(p_text)) > 0)

      or (t.match_type = 'word'     and lower(p_text) ~ ('(^|[^[:alnum:]])'

                                    || regexp_replace(lower(t.term), '([][\\.^$*+?(){}|-])', '\\\1',

'g')

                                    || '($|[^[:alnum:]])'))

      or (t.match_type = 'regex'    and p_text ~* t.term))

$$;

-- R12: regex do QT nhập phải hợp lệ, nếu không mọi lần lọc sẽ lỗi
create or replace function private.tg_banned_terms_validate() returns trigger
language plpgsql set search_path = '' as
$$ begin

   if new.match_type = 'regex' then perform '' ~ new.term; end if; -- regex sai -> lỗi 2201B
   return new;
end $$;
create trigger banned_terms_validate before insert or update on private.banned_terms
   for each row execute function private.tg_banned_terms_validate();

create or replace function private.contains_link(p_text text) returns boolean
language sql immutable set search_path = '' as
$$ select coalesce(p_text ~* '(https?://|www\.|[a-z0-9-]+\.(com|net|org|vn|io|xyz|me|cc)(/|\s|$))',
false) $$;

-- Truyện đang công khai (dùng trong RLS và kiểm tra nghiệp vụ).
create or replace function private.novel_public(p_novel uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.novels n where n.id = p_novel and n.moderation_status =
'approved'

                                and n.deleted_at is null and not n.author_hidden) $$;

-- Người xem được thấy truyện: công khai + (không 18+ hoặc đã bật xem 18+).
create or replace function private.novel_visible(p_novel uuid) returns boolean
language sql stable security definer set search_path = '' as
$$

   select exists (
       select 1 from public.novels n
       where n.id = p_novel and n.moderation_status = 'approved' and n.deleted_at is null and not

n.author_hidden
          and (not n.is_mature or coalesce((select s.show_mature from public.user_settings s
                                                                          where s.user_id = (select auth.uid())), false)))

$$;

create or replace function private.owns_novel(p_user uuid, p_novel uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.novels where id = p_novel and uploader_id = p_user) $$;

create or replace function private.chapter_novel(p_chapter uuid) returns uuid
language sql stable security definer set search_path = '' as
$$ select novel_id from public.chapters where id = p_chapter $$;

-- ---------------------------------------------------------------------
-- 2. Hạn mức AI (C7, L16): tính theo ký tự, trừ một lần / người / chương / ngày,
-- có trần ngày toàn hệ thống và phần dành riêng cho kiểm duyệt.
-- ---------------------------------------------------------------------

create or replace function private.charge_translation_quota(

p_user uuid, p_chapter uuid, p_units int, p_translation uuid) returns boolean

language plpgsql security definer set search_path = '' as

$$

declare

v_day        date := private.vn_today();

v_limit int := private.role_limit(p_user, 'quota.translate_chars', 300000);

v_budget bigint := private.config_int('ai.daily_budget_chars', 20000000);

v_reserve int := private.config_int('ai.moderation_reserve_pct', 20);

v_used int;

v_global bigint;

begin

    -- Đã trừ cho chương này hôm nay: không trừ lại (dịch tiếp, gọi nhiều lần).

    if exists (select 1 from private.ai_quota_charges

             where user_id = p_user and chapter_id = p_chapter and day = v_day) then

    return true;

    end if;

    if p_units > v_limit then return false; end if;           -- sửa lỗi T1

   insert into private.ai_quota_daily (user_id, feature, day, used) values (p_user, 'translate', v_day,
0)

   on conflict do nothing;
   select used into v_used from private.ai_quota_daily

     where user_id = p_user and feature = 'translate' and day = v_day for update;
   if v_used + p_units > v_limit then return false; end if;

   insert into private.ai_budget_daily (day, feature, units) values (v_day, 'translate', 0) on conflict
do nothing;

   select units into v_global from private.ai_budget_daily where day = v_day and feature = 'translate'
for update;

   if v_global + p_units > v_budget * (100 - v_reserve) / 100 then return false; end if;

   update private.ai_quota_daily set used = used + p_units
     where user_id = p_user and feature = 'translate' and day = v_day;

   update private.ai_budget_daily set units = units + p_units where day = v_day and feature =
'translate';

   insert into private.ai_quota_charges (user_id, chapter_id, day, units, translation_id)
   values (p_user, p_chapter, v_day, p_units, p_translation);
   return true;
end $$;

create or replace function private.refund_translation_quota(p_translation uuid) returns void
language plpgsql security definer set search_path = '' as
$$
declare c record;
begin

   for c in delete from private.ai_quota_charges where translation_id = p_translation returning * loop
       update private.ai_quota_daily set used = greatest(used - c.units, 0)
         where user_id = c.user_id and feature = 'translate' and day = c.day;
       update private.ai_budget_daily set units = greatest(units - c.units, 0)
         where day = c.day and feature = 'translate';

   end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. Trigger chung
-- ---------------------------------------------------------------------
create or replace function private.tg_set_updated_at() returns trigger
language plpgsql set search_path = '' as
$$ begin new.updated_at := now(); return new; end $$;

create or replace function private.tg_audit() returns trigger
language plpgsql security definer set search_path = '' as
$$
begin

   insert into private.audit_log (actor_id, action, table_name, row_id, old_data, new_data)
   values (private.actor(), tg_op, tg_table_name,

                  coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id', to_jsonb(new) ->> 'key',
to_jsonb(old) ->> 'key',

                                  to_jsonb(new) ->> 'user_id', to_jsonb(old) ->> 'user_id'),
                  case when tg_op <> 'INSERT' then to_jsonb(old) end,
                  case when tg_op <> 'DELETE' then to_jsonb(new) end);
   return coalesce(new, old);
end $$;

-- ---------------------------------------------------------------------
-- 4. Người dùng
-- ---------------------------------------------------------------------
-- Tạo hồ sơ khi đăng ký. Username sinh tự động, thử lại khi trùng (sửa lỗi T7).
create or replace function private.tg_handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as
$$
declare

   v_base text := left(regexp_replace(lower(coalesce(new.raw_user_meta_data ->> 'username', 'user')),
'[^a-z0-9_]', '', 'g'), 20);

   v_name text;
   i int := 0;
begin
   if char_length(v_base) < 3 then v_base := 'user'; end if;
   loop

       v_name := v_base || '_' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
       begin

          insert into public.profiles (id, username, display_name)
          values (new.id, v_name, left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
v_name), 50));
          exit;
       exception when unique_violation then
          i := i + 1;
          if i >= 5 then raise; end if;
       end;
   end loop;
   insert into public.user_settings (user_id) values (new.id);
   insert into public.user_roles (user_id, role) values (new.id, 'reader');
   return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
   for each row execute function private.tg_handle_new_user();

-- Đồng bộ trạng thái khóa từ Auth sang profiles (khi QT khóa qua Admin API).
create or replace function private.tg_sync_ban() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin

   update public.profiles set banned_until = new.banned_until where id = new.id
       and banned_until is distinct from new.banned_until;

   return new;
end $$;
create trigger on_auth_user_banned after update of banned_until on auth.users

   for each row execute function private.tg_sync_ban();

create trigger profiles_updated_at before update on public.profiles
   for each row execute function private.tg_set_updated_at();

create trigger user_settings_updated_at before update on public.user_settings
   for each row execute function private.tg_set_updated_at();

create trigger user_roles_audit after insert or update or delete on public.user_roles
   for each row execute function private.tg_audit();

create trigger app_config_audit after insert or update or delete on public.app_config
   for each row execute function private.tg_audit();

create trigger profiles_ban_audit after update of banned_until, muted_until, trust_level on
public.profiles

   for each row execute function private.tg_audit();

-- ---------------------------------------------------------------------
-- 5. Truyện
-- ---------------------------------------------------------------------
create or replace function private.tg_novel_before() returns trigger
language plpgsql set search_path = '' as
$$
begin

   new.search_vector :=
            setweight(to_tsvector('simple', extensions.unaccent(coalesce(new.title, ''))), 'A')

       || setweight(to_tsvector('simple', extensions.unaccent(coalesce(new.title_original, '') || ' '
                               || array_to_string(new.alt_titles, ' '))), 'A')

       || setweight(to_tsvector('simple', extensions.unaccent(coalesce(new.author_name, ''))), 'B')
       || setweight(to_tsvector('simple', extensions.unaccent(left(coalesce(new.description, ''), 2000))),
'C');
   -- published_at: lần đầu truyện được duyệt (sửa 4.15).
   if new.moderation_status = 'approved' and new.published_at is null then
       new.published_at := now();
   end if;
   if tg_op = 'UPDATE' then new.updated_at := now(); end if;
   return new;
end $$;
create trigger novels_before before insert or update on public.novels
   for each row execute function private.tg_novel_before();

create or replace function private.tg_novel_after() returns trigger
language plpgsql security definer set search_path = '' as
$$
begin

   if tg_op = 'INSERT' then
       insert into public.novel_stats (novel_id) values (new.id);
       if new.source_lang <> 'vi' then
          insert into public.glossaries (scope, novel_id, source_lang) values ('novel', new.id,

new.source_lang);

       end if;
   elsif new.slug is distinct from old.slug then

       insert into public.novel_slug_history (old_slug, novel_id) values (old.slug, new.id)
       on conflict (old_slug) do update set novel_id = excluded.novel_id, changed_at = now();
   end if;
   return null;
end $$;
create trigger novels_after after insert or update of slug on public.novels
   for each row execute function private.tg_novel_after();

-- Thống kê chương: luôn tính lại, không cộng dồn (sửa lỗi T4).
create or replace function private.refresh_chapter_stats(p_novel uuid) returns void
language sql security definer set search_path = '' as
$$

   update public.novel_stats s set
       chapter_count = q.cnt, latest_chapter_at = q.latest, updated_at = now()

   from (select count(*)::int cnt, max(published_at) latest from public.chapters
              where novel_id = p_novel and moderation_status = 'approved' and deleted_at is null) q

   where s.novel_id = p_novel
$$;

create or replace function private.tg_chapter_before() returns trigger
language plpgsql set search_path = '' as
$$
begin

   if tg_op = 'INSERT' or new.content is distinct from old.content then
       new.content_hash := private.content_hash(new.content);
       new.char_count := char_length(new.content);

   end if;
   if new.moderation_status = 'approved' and new.published_at is null then

       new.published_at := now();
   end if;
   if tg_op = 'UPDATE' then new.updated_at := now(); end if;
   return new;
end $$;
create trigger chapters_before before insert or update on public.chapters
   for each row execute function private.tg_chapter_before();

create or replace function private.tg_chapter_after() returns trigger
language plpgsql security definer set search_path = '' as
$$
begin

   if tg_op = 'DELETE' then
       perform private.refresh_chapter_stats(old.novel_id);
       delete from public.reports where target_type = 'chapter' and target_id = old.id;
       delete from public.moderation_queue where target_type = 'chapter' and target_id = old.id;

   elsif tg_op = 'INSERT'
         or new.moderation_status is distinct from old.moderation_status
         or new.deleted_at is distinct from old.deleted_at then

       perform private.refresh_chapter_stats(new.novel_id);
   end if;
   return null;
end $$;
create trigger chapters_after after insert or update or delete on public.chapters
   for each row execute function private.tg_chapter_after();

create or replace function private.tg_novel_deleted() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin

   delete from public.reports where target_type = 'novel' and target_id = old.id;
   delete from public.moderation_queue where target_type = 'novel' and target_id = old.id;
   return null;
end $$;
create trigger novels_deleted after delete on public.novels
   for each row execute function private.tg_novel_deleted();

-- Đếm chương đã có bản dịch chính: tính lại bằng count distinct (sửa 4.5).
create or replace function private.tg_translation_stats() returns trigger
language plpgsql security definer set search_path = '' as
$$
declare v_novel uuid := private.chapter_novel(coalesce(new.chapter_id, old.chapter_id));
begin

   if tg_op = 'UPDATE' and new.is_canonical is not distinct from old.is_canonical then return null; end
if;

   update public.novel_stats set translated_chapter_count = (
       select count(distinct t.chapter_id)::int from public.chapter_translations t
       join public.chapters c on c.id = t.chapter_id
       where c.novel_id = v_novel and t.is_canonical and c.deleted_at is null), updated_at = now()

   where novel_id = v_novel;
   return null;
end $$;
create trigger translations_stats after insert or update of is_canonical or delete on

public.chapter_translations
   for each row execute function private.tg_translation_stats();

create trigger translations_updated_at before update on public.chapter_translations
   for each row execute function private.tg_set_updated_at();

-- Yêu thích
create or replace function private.tg_favorite_stats() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin

   update public.novel_stats set favorite_count = favorite_count + case when tg_op = 'INSERT' then 1 else
-1 end,

                updated_at = now()
     where novel_id = coalesce(new.novel_id, old.novel_id);
   return null;
end $$;
create trigger favorites_stats after insert or delete on public.favorites
   for each row execute function private.tg_favorite_stats();

-- Đánh giá: chỉ tính bản approved
create or replace function private.tg_rating_stats() returns trigger
language plpgsql security definer set search_path = '' as
$$
declare v_novel uuid := coalesce(new.novel_id, old.novel_id);
begin

   update public.novel_stats s set rating_count = q.c, rating_sum = q.s, updated_at = now()
   from (select count(*)::int c, coalesce(sum(score), 0)::int s from public.novel_ratings

              where novel_id = v_novel and moderation_status = 'approved') q
   where s.novel_id = v_novel;
   return null;
end $$;
create trigger ratings_stats after insert or update or delete on public.novel_ratings
   for each row execute function private.tg_rating_stats();
create trigger ratings_updated_at before update on public.novel_ratings
   for each row execute function private.tg_set_updated_at();

-- Dấu trang: tối đa 500 / người, khóa theo người dùng để chống chèn đồng thời (4.9).
create or replace function private.tg_limit_bookmarks() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin

   perform pg_advisory_xact_lock(hashtext('bookmarks:' || new.user_id::text));
   if (select count(*) from public.bookmarks where user_id = new.user_id) >= 500 then

       perform private.raise('PT409', 'Đã đạt tối đa 500 dấu trang');
   end if;
   return new;
end $$;
create trigger bookmarks_limit before insert on public.bookmarks
   for each row execute function private.tg_limit_bookmarks();

-- ---------------------------------------------------------------------
-- 6. Thuật ngữ: tăng phiên bản khi tập thuật ngữ đã duyệt thay đổi (kể cả xóa)
-- ---------------------------------------------------------------------
create or replace function private.tg_glossary_version() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin

   if (tg_op = 'INSERT' and new.status = 'approved')
         or (tg_op = 'DELETE' and old.status = 'approved')
         or (tg_op = 'UPDATE' and (old.status = 'approved' or new.status = 'approved')
                and (old.status, old.target_term, old.source_term, old.aliases, old.term_type)
                       is distinct from (new.status, new.target_term, new.source_term, new.aliases,

new.term_type)) then
       update public.glossaries set version = version + 1, updated_at = now()
         where id = coalesce(new.glossary_id, old.glossary_id);

   end if;
   return null;
end $$;
create trigger glossary_terms_version after insert or update or delete on public.glossary_terms
   for each row execute function private.tg_glossary_version();

-- Dấu vân tay bộ thuật ngữ dùng khi dịch: "n:<ver>|g<id>:<ver>|global:<ver>" (4.5).
create or replace function private.glossary_fingerprint(p_novel uuid) returns text
language sql stable security definer set search_path = '' as
$$

   select coalesce(string_agg(
                    case g.scope when 'novel' then 'n' when 'genre' then 'g' || g.genre_id else 'global' end
                    || ':' || g.version, '|' order by g.scope, g.genre_id), '')

   from public.glossaries g
   join public.novels n on n.id = p_novel
   where (g.scope = 'novel' and g.novel_id = p_novel)

         or (g.scope = 'global' and g.source_lang = n.source_lang)
         or (g.scope = 'genre' and g.source_lang = n.source_lang

                and g.genre_id in (select genre_id from public.novel_genres where novel_id = p_novel))
$$;

-- ---------------------------------------------------------------------
-- 7. Bình luận và biểu cảm
-- ---------------------------------------------------------------------
create or replace function private.notify_enabled(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce((select (notify ->> p_key)::boolean from public.user_settings where user_id =
p_user), true) $$;

create or replace function private.tg_comment_before() returns trigger
language plpgsql security definer set search_path = '' as
$$
declare p public.comments;
begin

   if tg_op = 'INSERT' then
       -- Cột đếm chỉ trigger ghi (sửa lỗi T5)
       new.reply_count := 0; new.reaction_total := 0; new.reaction_counts := '{}';
       new.edited_at := null; new.deleted_at := null;
       if new.parent_id is not null then
          select * into p from public.comments where id = new.parent_id;
          if p.parent_id is not null then perform private.raise('PT400', 'Chỉ trả lời được bình luận gốc');

end if;
          if p.novel_id <> new.novel_id or p.chapter_id is distinct from new.chapter_id then
              perform private.raise('PT400', 'Trả lời phải cùng truyện, cùng chương với bình luận gốc');
          end if;
          if p.deleted_at is not null or p.moderation_status <> 'approved' then
              perform private.raise('PT409', 'Bình luận gốc không còn hiển thị');
          end if;

       end if;
   end if;
   return new;
end $$;
create trigger comments_before before insert on public.comments
   for each row execute function private.tg_comment_before();

create or replace function private.tg_comment_after() returns trigger
language plpgsql security definer set search_path = '' as
$$
declare v_target uuid; v_owner uuid;
begin

   if tg_op = 'INSERT' then
       if new.parent_id is not null then
          update public.comments set reply_count = reply_count + 1 where id = new.parent_id
          returning user_id into v_target;
          if v_target is not null and v_target <> new.user_id and private.notify_enabled(v_target,

'comment_reply') then
              -- Thông báo không chứa nội dung (L6)
              insert into public.notifications (user_id, type, actor_id, novel_id, chapter_id, comment_id)
              values (v_target, 'comment_reply', new.user_id, new.novel_id, new.chapter_id, new.id);

          end if;
       else

          select uploader_id into v_owner from public.novels where id = new.novel_id;
          if v_owner is not null and v_owner <> new.user_id and private.notify_enabled(v_owner,
'novel_comment') then

              insert into public.notifications as n (user_id, type, actor_id, novel_id, data)
              values (v_owner, 'novel_comment', new.user_id, new.novel_id, '{"count":1}')
              on conflict (user_id, novel_id) where type = 'novel_comment' and read_at is null
              do update set actor_id = excluded.actor_id, created_at = now(),

                                        data = jsonb_build_object('count', coalesce((n.data ->> 'count')::int, 1) + 1);
          end if;
       end if;
   elsif tg_op = 'UPDATE' then
       -- Bị ẩn: gỡ thông báo đã tạo (L6) và báo cho người viết (L19)
       if new.moderation_status in ('flagged','rejected') and old.moderation_status = 'approved' then
          delete from public.notifications where comment_id = new.id and type in
('comment_reply','comment_reaction');
          if new.user_id is not null then

              insert into public.notifications (user_id, type, novel_id, chapter_id, comment_id, data)
              values (new.user_id, 'comment_hidden', new.novel_id, new.chapter_id, new.id,

                             jsonb_build_object('status', new.moderation_status));
          end if;
       end if;
       if new.deleted_at is not null and old.deleted_at is null and new.parent_id is not null then
          update public.comments set reply_count = greatest(reply_count - 1, 0) where id = new.parent_id;
       end if;
   elsif tg_op = 'DELETE' then
       if old.parent_id is not null and old.deleted_at is null then
          update public.comments set reply_count = greatest(reply_count - 1, 0) where id = old.parent_id;
       end if;
       delete from public.reports where target_type = 'comment' and target_id = old.id;
       delete from public.moderation_queue where target_type = 'comment' and target_id = old.id;
   end if;
   return null;

end $$;
create trigger comments_after after insert or update of moderation_status, deleted_at or delete on
public.comments

   for each row execute function private.tg_comment_after();

create or replace function private.refresh_reaction_counts(p_comment uuid) returns void
language sql security definer set search_path = '' as
$$

   update public.comments c set
       reaction_counts = coalesce((select jsonb_object_agg(reaction, n) from
                                         (select reaction, count(*) n from public.comment_reactions
                                           where comment_id = p_comment group by reaction) q), '{}'),
       reaction_total = (select count(*) from public.comment_reactions where comment_id = p_comment)

   where c.id = p_comment
$$;

create or replace function private.tg_reaction_after() returns trigger
language plpgsql security definer set search_path = '' as
$$
declare v_author uuid;
begin

   perform private.refresh_reaction_counts(coalesce(new.comment_id, old.comment_id));
   if tg_op = 'INSERT' then

       select user_id into v_author from public.comments where id = new.comment_id;
       if v_author is not null and v_author <> new.user_id and private.notify_enabled(v_author,
'comment_reaction') then

          insert into public.notifications as n (user_id, type, actor_id, novel_id, chapter_id, comment_id,
data)

          select v_author, 'comment_reaction', new.user_id, c.novel_id, c.chapter_id, c.id, '{"count":1}'
              from public.comments c where c.id = new.comment_id

          on conflict (user_id, comment_id) where type = 'comment_reaction' and read_at is null
          do update set actor_id = excluded.actor_id, created_at = now(),

                                    data = jsonb_build_object('count', coalesce((n.data ->> 'count')::int, 1) + 1);
       end if;
   end if;
   return null;
end $$;
create trigger comment_reactions_after after insert or update or delete on public.comment_reactions
   for each row execute function private.tg_reaction_after();

-- ---------------------------------------------------------------------
-- 8. Báo cáo: cộng trọng số; chỉ tự ẩn bình luận, truyện/chương chỉ vào hàng chờ ưu tiên (L5)
-- ---------------------------------------------------------------------
create or replace function private.tg_report_after() returns trigger
language plpgsql security definer set search_path = '' as
$$
declare

   v_weight int;
   v_threshold int := private.config_int('moderation.report_threshold', 3);
begin
   select coalesce(sum(weight), 0) into v_weight from public.reports

     where target_type = new.target_type and target_id = new.target_id and status = 'open';
   if v_weight >= v_threshold then

       if new.target_type = 'comment' then
          update public.comments set moderation_status = 'flagged'
            where id = new.target_id and moderation_status = 'approved';

       end if;
       perform private.enqueue(new.target_type, new.target_id, 'report', null, 8); -- R1
   end if;
   return null;
end $$;
create trigger reports_after after insert on public.reports
   for each row execute function private.tg_report_after();

create trigger moderation_queue_audit after update of status on public.moderation_queue
   for each row execute function private.tg_audit();

