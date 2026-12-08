-- RAW EXTRACT Phụ lục B.3. 03_rls_grants.sql từ docs/Nifi-Novel-Thiet-ke-v6.pdf
-- Dòng dài có thể bị PDF ngắt xuống dòng; đối chiếu PDF trước khi đưa vào supabase/migrations.

Thu hồi quyền, cấp SELECT, chính sách RLS, giới hạn thời gian truy vấn.

-- =====================================================================
-- Nifi Novel - Migration 0003: quyền và RLS
-- Nguyên tắc (4.1): anon/authenticated CHỈ ĐỌC qua Data API. Mọi thao tác ghi
-- đi qua /api/v1 -> RPC trong schema api (SECURITY DEFINER, chỉ service_role gọi được).
-- =====================================================================

-- Bật RLS cho mọi bảng public (bảng không có policy = không ai đọc được qua Data API).
do $$
declare t record;
begin

   for t in select tablename from pg_tables where schemaname = 'public' loop
       execute format('alter table public.%I enable row level security', t.tablename);
       execute format('revoke all on public.%I from anon, authenticated', t.tablename);

   end loop;
end $$;

-- private: không ai ngoài chủ sở hữu và service_role (không mở qua API).
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated, anon; -- để policy gọi được hàm tiện ích
grant execute on function

   private.is_staff_session(), private.novel_visible(uuid), private.novel_public(uuid),
   private.owns_novel(uuid, uuid), private.is_staff(uuid)
   to anon, authenticated;

-- api: chỉ service_role (máy chủ Next.js dùng secret key) gọi được.
grant usage on schema api to service_role;
revoke all on schema api from anon, authenticated;

-- service_role: Supabase cấp sẵn; khai báo lại để môi trường kiểm thử giống thật.
grant usage on schema public, private to service_role;
grant all on all tables in schema public, private to service_role;
grant all on all sequences in schema public, private to service_role;

-- ---------------------------------------------------------------------
-- Quyền SELECT (theo cột khi bảng có cột nội bộ)
-- ---------------------------------------------------------------------
grant select (id, username, display_name, bio, avatar_path, public_favorites, created_at)

   on public.profiles to anon, authenticated;
grant select on public.user_roles to anon;
grant select on public.user_settings, public.user_roles, public.author_requests,

   public.novel_revisions, public.chapter_revisions, public.translation_feedback,
   public.reading_progress, public.bookmarks, public.notifications, public.reports,
   public.novel_daily_stats
   to authenticated;
grant select on public.genres, public.novel_genres, public.novel_stats, public.novel_slug_history,
   public.stickers, public.announcements, public.favorites, public.novel_ratings,
public.comment_reactions
   to anon, authenticated;
grant select (id, slug, title, title_original, alt_titles, author_name, uploader_id, source_lang,
origin_lang,
   status, moderation_status, is_mature, author_hidden, featured_until, cover_path, description,
   search_vector, created_at, updated_at, published_at, deleted_at) on public.novels to anon,
authenticated;
grant select (id, novel_id, number, label, volume, title, content, char_count, moderation_status,
   created_at, updated_at, published_at, deleted_at) on public.chapters to anon, authenticated;
grant select (id, chapter_id, target_lang, glossary_fingerprint, provider, model, status, title,
paragraphs,
   total_paragraphs, is_canonical, created_at, updated_at, completed_at) on public.chapter_translations
to anon, authenticated;
grant select on public.glossaries to anon, authenticated;
grant select (id, glossary_id, source_term, target_term, term_type, aliases, status, replaces_term_id,
   proposed_by, note, priority, created_at, decided_at) on public.glossary_terms to anon, authenticated;
grant select (id, novel_id, chapter_id, parent_id, user_id, body, gif, sticker_id, is_spoiler,
moderation_status,
   reply_count, reaction_counts, reaction_total, created_at, edited_at, deleted_at) on public.comments to
anon, authenticated;
grant select (key, value) on public.app_config to anon, authenticated;
grant select on public.moderation_queue, public.takedown_requests, public.ai_usage,
public.ai_usage_daily
   to authenticated; -- bị RLS giới hạn cho KD/QT có aal2

-- ---------------------------------------------------------------------
-- Policy (chỉ SELECT)
-- ---------------------------------------------------------------------
create policy profiles_read on public.profiles for select to anon, authenticated using (true);
create policy user_settings_own on public.user_settings for select to authenticated

   using (user_id = (select auth.uid()));
-- Huy hiệu công khai chỉ gồm "Tác giả" (4.15); vai trò KD/QT không công khai để tránh bị nhắm tới
(R21)
create policy user_roles_read on public.user_roles for select to anon, authenticated

   using (role = 'author' or user_id = (select auth.uid()) or (select private.is_staff_session()));
create policy author_requests_read on public.author_requests for select to authenticated

   using (user_id = (select auth.uid()) or (select private.is_staff_session()));

create policy genres_read on public.genres for select to anon, authenticated using (is_active);

create policy novels_read on public.novels for select to anon, authenticated
   using (private.novel_visible(id)
                or uploader_id = (select auth.uid())
                or (select private.is_staff_session()));

create policy novel_stats_read on public.novel_stats for select to anon, authenticated
   using (private.novel_visible(novel_id) or private.owns_novel((select auth.uid()), novel_id));

create policy novel_genres_read on public.novel_genres for select to anon, authenticated
   using (private.novel_visible(novel_id) or private.owns_novel((select auth.uid()), novel_id));

create policy novel_slug_history_read on public.novel_slug_history for select to anon, authenticated
   using (private.novel_visible(novel_id));

create policy novel_daily_stats_read on public.novel_daily_stats for select to authenticated
   using (private.owns_novel((select auth.uid()), novel_id) or (select private.is_staff_session()));

create policy novel_revisions_read on public.novel_revisions for select to authenticated
   using (proposed_by = (select auth.uid()) or (select private.is_staff_session()));

create policy chapters_read on public.chapters for select to anon, authenticated
   using ((moderation_status = 'approved' and deleted_at is null and private.novel_visible(novel_id))
                or private.owns_novel((select auth.uid()), novel_id)
                or (select private.is_staff_session()));

create policy chapter_revisions_read on public.chapter_revisions for select to authenticated
   using (proposed_by = (select auth.uid()) or (select private.is_staff_session()));

create policy translations_read on public.chapter_translations for select to anon, authenticated
   using (status <> 'superseded' and exists (
                    select 1 from public.chapters c where c.id = chapter_id
                       and c.moderation_status = 'approved' and c.deleted_at is null and

private.novel_visible(c.novel_id))
                or (select private.is_staff_session()));

create policy translation_feedback_read on public.translation_feedback for select to authenticated
   using (user_id = (select auth.uid())
                or exists (select 1 from public.chapter_translations t join public.chapters c on c.id =

t.chapter_id
                                    where t.id = translation_id and private.owns_novel((select auth.uid()), c.novel_id))

                or (select private.is_staff_session()));

create policy glossaries_read on public.glossaries for select to anon, authenticated
   using (scope <> 'novel' or private.novel_visible(novel_id) or private.owns_novel((select auth.uid()),

novel_id));
-- R10: thuật ngữ đã duyệt chỉ công khai khi bảng thuật ngữ đó công khai (truyện nháp, đã gỡ thì ẩn)
create policy glossary_terms_read on public.glossary_terms for select to anon, authenticated

   using ((status = 'approved' and exists (select 1 from public.glossaries g where g.id = glossary_id
                                                                            and (g.scope <> 'novel' or

private.novel_visible(g.novel_id))))
                or proposed_by = (select auth.uid())
                or exists (select 1 from public.glossaries g where g.id = glossary_id
                                    and private.owns_novel((select auth.uid()), g.novel_id))
                or (select private.is_staff_session()));

create policy reading_progress_own on public.reading_progress for select to authenticated
   using (user_id = (select auth.uid()));

create policy bookmarks_own on public.bookmarks for select to authenticated
   using (user_id = (select auth.uid()));

create policy favorites_read on public.favorites for select to anon, authenticated
   using (user_id = (select auth.uid())
                or (exists (select 1 from public.profiles p where p.id = user_id and p.public_favorites)
                       and private.novel_visible(novel_id)));

create policy ratings_read on public.novel_ratings for select to anon, authenticated
   using ((moderation_status = 'approved' and private.novel_visible(novel_id)) or user_id = (select

auth.uid()));

create policy stickers_read on public.stickers for select to anon, authenticated using (is_active);
-- Bình luận: đã xóa mềm chỉ trả về khi còn trả lời (hiển thị "Bình luận đã bị xóa")
create policy comments_read on public.comments for select to anon, authenticated

   using ((moderation_status = 'approved' and (deleted_at is null or reply_count > 0)
                  and private.novel_visible(novel_id)
                  and (chapter_id is null or exists (select 1 from public.chapters ch where ch.id = chapter_id

-- R10
                                                                                  and ch.moderation_status = 'approved' and ch.deleted_at is

null)))
                or user_id = (select auth.uid())
                or (select private.is_staff_session()));

create policy comment_reactions_read on public.comment_reactions for select to anon, authenticated
   using (user_id = (select auth.uid()));

create policy notifications_own on public.notifications for select to authenticated
   using (user_id = (select auth.uid()));

create policy announcements_read on public.announcements for select to anon, authenticated
   using (starts_at <= now() and (ends_at is null or ends_at > now()));

create policy reports_read on public.reports for select to authenticated
   using (reporter_id = (select auth.uid()) or (select private.is_staff_session()));

create policy moderation_queue_staff on public.moderation_queue for select to authenticated
   using ((select private.is_staff_session()));

create policy takedown_staff on public.takedown_requests for select to authenticated
   using ((select private.is_staff_session()));

create policy ai_usage_staff on public.ai_usage for select to authenticated
   using ((select private.is_staff_session()));

create policy ai_usage_daily_staff on public.ai_usage_daily for select to authenticated
   using ((select private.is_staff_session()));

create policy app_config_public on public.app_config for select to anon, authenticated using
(is_public);

-- ---------------------------------------------------------------------
-- R13: giới hạn thời gian truy vấn qua Data API (Supabase mặc định anon 3s, authenticated 8s;
-- khai báo lại trong migration để môi trường nào cũng giống nhau). Sau khi đổi: notify pgrst,
'reload config'.
-- ---------------------------------------------------------------------
alter role anon set statement_timeout = '3s';
alter role authenticated set statement_timeout = '8s';

