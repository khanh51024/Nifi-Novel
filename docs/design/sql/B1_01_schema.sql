-- RAW EXTRACT Phụ lục B.1. 01_schema.sql từ docs/Nifi-Novel-Thiet-ke-v6.pdf
-- Dòng dài có thể bị PDF ngắt xuống dòng; đối chiếu PDF trước khi đưa vào supabase/migrations.

Bảng, enum, chỉ mục, chú thích.

-- =====================================================================
-- Nifi Novel - Migration 0001: schema, kiểu, bảng, index (bản 5)
-- Chạy trên Supabase (PostgreSQL 15+). Mọi bảng nghiệp vụ nằm ở public,
-- bảng nội bộ ở private, hàm ghi dữ liệu ở api (xem 03, 04).
-- =====================================================================

create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
create schema if not exists api;
revoke all on schema private from public;
revoke all on schema api from public;

-- Supabase mặc định cấp mọi quyền trên bảng mới trong public cho anon, authenticated.
-- Thu hồi để chỉ cấp lại quyền SELECT ở file 03.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public;
alter default privileges in schema api revoke execute on functions from public;

-- ---------------------------------------------------------------------

-- Kiểu liệt kê

-- ---------------------------------------------------------------------

create type public.app_role        as enum ('reader','author','moderator','admin');

create type public.lang            as enum ('en','zh','vi');

create type public.novel_status    as enum ('ongoing','completed','hiatus');

create type public.moderation_status as enum ('draft','pending','approved','rejected','flagged');

create type public.revision_status as enum ('pending','approved','rejected','withdrawn');

create type public.translation_status as enum ('processing','done','failed','superseded');

create type public.ai_provider     as enum ('gemini','openrouter','grok','human');

create type public.ai_feature      as enum ('translate','moderation','glossary_extract');

create type public.ai_call_status  as enum ('ok','error','blocked');

create type public.glossary_scope  as enum ('global','genre','novel');

create type public.term_type       as enum ('person','place','sect','skill','item','realm','other');

create type public.term_status     as enum ('proposed','approved','rejected','superseded');

create type public.reaction_type   as enum ('like','love','haha','wow','sad','angry');

create type public.notification_type as enum

('new_chapter','comment_reply','comment_reaction','novel_comment',

'moderation_result','report_result','author_request_result',

                                                'comment_hidden','warning');

create type public.target_type       as enum

('novel','chapter','comment','rating','glossary_term','profile');

create type public.report_reason     as enum ('copyright','sexual','violence','hate','spam','other');

create type public.report_status     as enum ('open','resolved','dismissed');

create type public.queue_status      as enum ('pending','approved','rejected');

create type public.queue_source      as enum ('submit','revision','report','ai_flag','appeal');

create type public.auto_decision     as enum ('approve','review','reject','error');

create type public.request_status    as enum ('pending','approved','rejected');

create type public.feedback_status as enum ('open','resolved','dismissed');

create type public.announcement_level as enum ('info','warning');

-- ---------------------------------------------------------------------

-- Người dùng

-- ---------------------------------------------------------------------

create table public.profiles (

    id               uuid primary key references auth.users(id) on delete cascade,

username             extensions.citext not null unique

                     check (username::text ~ '^[a-z0-9_]{3,30}$'),

display_name         text not null check (char_length(display_name) between 1 and 50),

bio                  text check (char_length(bio) <= 300),

avatar_path          text check (char_length(avatar_path) <= 300),

public_favorites boolean not null default false,

trust_level          smallint not null default 0 check (trust_level between 0 and 3),

is_system            boolean not null default false,

banned_until         timestamptz,

muted_until          timestamptz,

username_changed_at timestamptz,

created_at           timestamptz not null default now(),

updated_at           timestamptz not null default now()

);

comment on table public.profiles is 'Hồsơ người dùng, một dòng cho mỗi tài khoản trong auth.users';

comment on column public.profiles.id is 'Trùng auth.users.id';

comment on column public.profiles.username is 'Tên người dùng duy nhất, không phân biệt hoa thường';

comment on column public.profiles.display_name is 'Tên hiển thị';

comment on column public.profiles.bio is 'Giới thiệu ngắn';

comment on column public.profiles.avatar_path is 'Đường dẫn ảnh đại diện trong bucket avatars';

comment on column public.profiles.public_favorites is 'Cho người khác xem danh sách yêu thích';

comment on column public.profiles.trust_level is 'Độ tin cậy 0 (mới) đến 3, do hệ thống hoặc kiểm duyệt

viên đặt';

comment on column public.profiles.is_system is 'Tài khoản hệ thống nhận truyện của người đã xóa tài

khoản';

comment on column public.profiles.banned_until is 'Bị khóa tới thời điểm này; mọi thao tác ghi bị từ

chối';

comment on column public.profiles.muted_until is 'Bị cấm bình luận, đánh giá tới thời điểm này';

comment on column public.profiles.username_changed_at is 'Lần đổi username gần nhất (giới hạn 30 ngày)';

comment on column public.profiles.created_at is 'Thời điểm tạo';

comment on column public.profiles.updated_at is 'Thời điểm sửa gần nhất';

create table public.user_settings (

user_id        uuid primary key references public.profiles(id) on delete cascade,

reader         jsonb not null default '{}' check (jsonb_typeof(reader) = 'object' and

pg_column_size(reader) <= 4096),

voice          jsonb not null default '{}' check (jsonb_typeof(voice) = 'object' and

pg_column_size(voice) <= 4096),

notify         jsonb not null default '{}' check (jsonb_typeof(notify) = 'object' and

pg_column_size(notify) <= 4096),

show_mature boolean not null default false,

updated_at timestamptz not null default now()

);

comment on table public.user_settings is 'Cài đặt cá nhân';

comment on column public.user_settings.user_id is 'Người dùng';

comment on column public.user_settings.reader is 'Cài đặt giao diện đọc (màu nền, font, cỡ chữ...)';

comment on column public.user_settings.voice is 'Cài đặt giọng đọc gần nhất (gợi ý cho thiết bị mới)';

comment on column public.user_settings.notify is 'Bật, tắt từng loại thông báo';

comment on column public.user_settings.show_mature is 'Đã xác nhận đủ 18 tuổi và muốn xem truyện gắn

nhãn trưởng thành';

comment on column public.user_settings.updated_at is 'Thời điểm sửa gần nhất';

create table public.user_roles (

user_id uuid not null references public.profiles(id) on delete cascade,

    role       public.app_role not null,

granted_by uuid references public.profiles(id) on delete set null,

created_at timestamptz not null default now(),

    primary key (user_id, role)

);

comment on table public.user_roles is 'Vai trò của người dùng (một người có thểcó nhiều vai trò)';

comment on column public.user_roles.user_id is 'Người dùng';

comment on column public.user_roles.role is 'Vai trò';

comment on column public.user_roles.granted_by is 'Quản trị viên cấp vai trò';

comment on column public.user_roles.created_at is 'Thời điểm cấp';

create table public.author_requests (

    id             uuid primary key default gen_random_uuid(),

user_id            uuid not null references public.profiles(id) on delete cascade,

message            text not null check (char_length(message) between 1 and 1000),

status             public.request_status not null default 'pending',

reviewed_by        uuid references public.profiles(id) on delete set null,

decision_reason text check (char_length(decision_reason) <= 500),

created_at         timestamptz not null default now(),

reviewed_at        timestamptz

);

comment on table public.author_requests is 'Yêu cầu trở thành tác giả';

comment on column public.author_requests.id is 'Mã yêu cầu';

comment on column public.author_requests.user_id is 'Người gửi';

comment on column public.author_requests.message is 'Lời giới thiệu, kếhoạch đăng truyện';

comment on column public.author_requests.status is 'Trạng thái xửlý';

comment on column public.author_requests.reviewed_by is 'Quản trị viên xửlý';

comment on column public.author_requests.decision_reason is 'Lý do quyết định';

comment on column public.author_requests.created_at is 'Thời điểm gửi';

comment on column public.author_requests.reviewed_at is 'Thời điểm xửlý';

-- ---------------------------------------------------------------------

-- Truyện, chương

-- ---------------------------------------------------------------------

create table public.genres (

    id        smallint generated always as identity primary key,

slug         text not null unique check (slug ~ '^[a-z0-9-]{1,60}$'),

name         text not null check (char_length(name) between 1 and 60),

description text check (char_length(description) <= 500),

sort_order smallint not null default 0,

is_active boolean not null default true

);

comment on table public.genres is 'Thểloại truyện';

comment on column public.genres.id is 'Mã thểloại';

comment on column public.genres.slug is 'Định danh trên URL';

comment on column public.genres.name is 'Tên tiếng Việt';

comment on column public.genres.description is 'Mô tả';

comment on column public.genres.sort_order is 'Thứ tự hiển thị';

comment on column public.genres.is_active is 'Còn sửdụng';

create table public.novels (

    id                  uuid primary key default gen_random_uuid(),

slug                  text not null unique check (slug ~ '^[a-z0-9-]{1,120}$'),

title                 text not null check (char_length(title) between 1 and 300),

title_original        text check (char_length(title_original) <= 300),

alt_titles            text[] not null default '{}' check (cardinality(alt_titles) <= 10),

author_name           text check (char_length(author_name) <= 200),

uploader_id           uuid not null references public.profiles(id) on delete restrict,

source_lang             public.lang not null,

origin_lang             public.lang,

status                  public.novel_status not null default 'ongoing',

moderation_status public.moderation_status not null default 'draft',

is_mature               boolean not null default false,

author_hidden           boolean not null default false,

featured_until        timestamptz,

cover_path            text check (cover_path ~ '^[0-9a-f-]{36}/[a-f0-9]{16,64}\.webp$'), -- R4:

{novel_id}/{hash}.webp

description           text check (char_length(description) <= 5000),

search_vector         tsvector,

rights_confirmed_at timestamptz,

created_at            timestamptz not null default now(),

updated_at            timestamptz not null default now(),

published_at          timestamptz,

deleted_at            timestamptz

);

comment on table public.novels is 'Truyện. Nội dung đang công khai; bản sửa chờ duyệt nằm ở

novel_revisions';

comment on column public.novels.id is 'Mã truyện';

comment on column public.novels.slug is 'Định danh trên URL, sinh một lần; slug cũ lưu ở

novel_slug_history';

comment on column public.novels.title is 'Tên truyện tiếng Việt (bắt buộc kểcả truyện tiếng Anh, tiếng

Trung)';

comment on column public.novels.title_original is 'Tên gốc';

comment on column public.novels.alt_titles is 'Tên khác, tối đa 10';

comment on column public.novels.author_name is 'Tác giả gốc';

comment on column public.novels.uploader_id is 'Người đăng (chủ truyện)';

comment on column public.novels.source_lang is 'Ngôn ngữ nội dung chương; vi thì không cần dịch';

comment on column public.novels.origin_lang is 'Ngôn ngữ gốc của tác phẩm khi đăng bản dịch tiếng Việt

do người dịch';

comment on column public.novels.status is 'Tình trạng sáng tác';

comment on column public.novels.moderation_status is 'Trạng thái kiểm duyệt của bản đang công khai';

comment on column public.novels.is_mature is 'Có yếu tốbạo lực hoặc nhạy cảm, chỉ hiện với người đã xác

nhận 18 tuổi';
comment on column public.novels.author_hidden is 'Tác giả tạm ẩn truyện';
comment on column public.novels.featured_until is 'Được ghim nổi bật tới thời điểm này';
comment on column public.novels.cover_path is 'Đường dẫn ảnh bìa, dạng {novel_id}/{hash}.webp';
comment on column public.novels.description is 'Mô tả tiếng Việt, bắt buộc khi gửi duyệt';
comment on column public.novels.search_vector is 'Vector tìm kiếm toàn văn, do trigger tính';
comment on column public.novels.rights_confirmed_at is 'Thời điểm người đăng cam kết có quyền đăng';
comment on column public.novels.created_at is 'Thời điểm tạo';
comment on column public.novels.updated_at is 'Thời điểm sửa nội dung gần nhất (không đổi khi thống kê
thay đổi)';
comment on column public.novels.published_at is 'Lần đầu được công khai';
comment on column public.novels.deleted_at is 'Xóa mềm';

create table public.novel_slug_history (
   old_slug text primary key,
   novel_id uuid not null references public.novels(id) on delete cascade,
   changed_at timestamptz not null default now()

);
comment on table public.novel_slug_history is 'Slug cũ đểchuyển hướng 301';
comment on column public.novel_slug_history.old_slug is 'Slug cũ';
comment on column public.novel_slug_history.novel_id is 'Truyện';
comment on column public.novel_slug_history.changed_at is 'Thời điểm đổi';

create table public.novel_stats (

novel_id                   uuid primary key references public.novels(id) on delete cascade,

chapter_count              int not null default 0 check (chapter_count >= 0),

translated_chapter_count int not null default 0 check (translated_chapter_count >= 0),

favorite_count             int not null default 0 check (favorite_count >= 0),

view_count                 bigint not null default 0 check (view_count >= 0),

views_7d                   int not null default 0 check (views_7d >= 0),

rating_count               int not null default 0 check (rating_count >= 0),

rating_sum                 int not null default 0 check (rating_sum >= 0),

latest_chapter_at          timestamptz,

updated_at                 timestamptz not null default now()

);

comment on table public.novel_stats is 'Sốliệu đếm sẵn của truyện, tách khỏi novels đểkhông đổi

updated_at và tránh khóa dòng nóng';

comment on column public.novel_stats.novel_id is 'Truyện';

comment on column public.novel_stats.chapter_count is 'Sốchương đang công khai';

comment on column public.novel_stats.translated_chapter_count is 'Sốchương có bản dịch tiếng Việt

chính';

comment on column public.novel_stats.favorite_count is 'Sốlượt yêu thích';

comment on column public.novel_stats.view_count is 'Tổng lượt xem';

comment on column public.novel_stats.views_7d is 'Lượt xem 7 ngày gần nhất (pg_cron tính hằng ngày)';

comment on column public.novel_stats.rating_count is 'Sốlượt đánh giá đang hiển thị';

comment on column public.novel_stats.rating_sum is 'Tổng điểm đánh giá';

comment on column public.novel_stats.latest_chapter_at is 'Thời điểm công khai chương mới nhất';

comment on column public.novel_stats.updated_at is 'Thời điểm cập nhật sốliệu';

create table public.novel_daily_stats (

novel_id uuid not null references public.novels(id) on delete cascade,

    day    date not null,

views int not null default 0 check (views >= 0),

    primary key (novel_id, day)

);

comment on table public.novel_daily_stats is 'Lượt xem theo ngày (giờ Việt Nam) cho thống kê của tác

giả';

comment on column public.novel_daily_stats.novel_id is 'Truyện';

comment on column public.novel_daily_stats.day is 'Ngày';

comment on column public.novel_daily_stats.views is 'Sốlượt xem';

create table public.novel_genres (
   novel_id uuid not null references public.novels(id) on delete cascade,
   genre_id smallint not null references public.genres(id) on delete restrict,
   primary key (novel_id, genre_id)

);
comment on table public.novel_genres is 'Truyện thuộc thểloại (tối đa 5 thểloại mỗi truyện)';
comment on column public.novel_genres.novel_id is 'Truyện';
comment on column public.novel_genres.genre_id is 'Thểloại';

create table public.novel_revisions (

    id          uuid primary key default gen_random_uuid(),

novel_id        uuid not null references public.novels(id) on delete cascade,

proposed_by uuid references public.profiles(id) on delete set null,

title           text not null check (char_length(title) between 1 and 300),

title_original text check (char_length(title_original) <= 300),

alt_titles      text[] not null default '{}' check (cardinality(alt_titles) <= 10),

author_name text check (char_length(author_name) <= 200),

description text check (char_length(description) <= 5000),

cover_path      text check (cover_path ~ '^[0-9a-f-]{36}/[a-f0-9]{16,64}\.webp$'),

is_mature       boolean not null default false,

status          public.revision_status not null default 'pending',

created_at      timestamptz not null default now(),

decided_at      timestamptz

);

comment on table public.novel_revisions is 'Bản sửa thông tin truyện đã công khai, chờ duyệt; bản cũ

vẫn hiển thị';

comment on column public.novel_revisions.id is 'Mã bản sửa';

comment on column public.novel_revisions.novel_id is 'Truyện';

comment on column public.novel_revisions.proposed_by is 'Người sửa';

comment on column public.novel_revisions.title is 'Tên mới';

comment on column public.novel_revisions.title_original is 'Tên gốc mới';

comment on column public.novel_revisions.alt_titles is 'Tên khác mới';

comment on column public.novel_revisions.author_name is 'Tác giả gốc mới';

comment on column public.novel_revisions.description is 'Mô tả mới';

comment on column public.novel_revisions.cover_path is 'Ảnh bìa mới';

comment on column public.novel_revisions.is_mature is 'Nhãn trưởng thành mới';

comment on column public.novel_revisions.status is 'Trạng thái bản sửa';

comment on column public.novel_revisions.created_at is 'Thời điểm gửi';

comment on column public.novel_revisions.decided_at is 'Thời điểm quyết định';

create table public.chapters (

    id               uuid primary key default gen_random_uuid(),

novel_id             uuid not null references public.novels(id) on delete cascade,

    number           int not null check (number > 0),

    label            text check (char_length(label) <= 50),

volume               smallint check (volume between 1 and 999),

title                text not null check (char_length(title) between 1 and 300),

content              text not null check (char_length(content) between 1 and 100000),

char_count           int not null default 0,

content_hash         bytea not null default '\x',

moderation_status public.moderation_status not null default 'draft',

created_at           timestamptz not null default now(),

updated_at           timestamptz not null default now(),

published_at         timestamptz,

notified_at          timestamptz,

deleted_at           timestamptz,

    constraint chapters_novel_number_key unique (novel_id, number) deferrable initially immediate,

    constraint chapters_id_novel_key unique (id, novel_id)

);

comment on table public.chapters is 'Chương (nội dung đang công khai); bản sửa chờ duyệt nằm ở

chapter_revisions';

comment on column public.chapters.id is 'Mã chương';

comment on column public.chapters.novel_id is 'Truyện';

comment on column public.chapters.number is 'Sốthứ tự, dùng sắp xếp và trên URL (chuong-{number})';

comment on column public.chapters.label is 'Nhãn hiển thị tùy chọn, ví dụ "Ngoại truyện 1"';

comment on column public.chapters.volume is 'Sốquyển (tùy chọn), dùng đểnhóm mục lục (4.12)';

comment on column public.chapters.title is 'Tiêu đềchương (ngôn ngữ gốc)';

comment on column public.chapters.content is 'Nội dung văn bản thuần, đoạn văn phân tách bằng dòng

trống';

comment on column public.chapters.char_count is 'Sốký tự, trigger tính';

comment on column public.chapters.content_hash is 'SHA-256 của nội dung, trigger tính; dùng chống trùng

và kiểm tra bản dịch còn khớp';

comment on column public.chapters.moderation_status is 'Trạng thái kiểm duyệt';

comment on column public.chapters.created_at is 'Thời điểm tạo';

comment on column public.chapters.updated_at is 'Thời điểm sửa gần nhất';

comment on column public.chapters.published_at is 'Lần đầu được công khai';

comment on column public.chapters.notified_at is 'Đã gửi thông báo chương mới (pg_cron đặt)';

comment on column public.chapters.deleted_at is 'Xóa mềm';

create table public.chapter_revisions (

    id          uuid primary key default gen_random_uuid(),

chapter_id uuid not null references public.chapters(id) on delete cascade,

proposed_by uuid references public.profiles(id) on delete set null,

title           text not null check (char_length(title) between 1 and 300),

content         text not null check (char_length(content) between 1 and 100000),

content_hash bytea not null default '\x',

status          public.revision_status not null default 'pending',

created_at timestamptz not null default now(),

decided_at timestamptz

);

comment on table public.chapter_revisions is 'Bản sửa của chương đã công khai, chờ duyệt';

comment on column public.chapter_revisions.id is 'Mã bản sửa';

comment on column public.chapter_revisions.chapter_id is 'Chương';

comment on column public.chapter_revisions.proposed_by is 'Người sửa';

comment on column public.chapter_revisions.title is 'Tiêu đềmới';

comment on column public.chapter_revisions.content is 'Nội dung mới';

comment on column public.chapter_revisions.content_hash is 'SHA-256 nội dung mới';

comment on column public.chapter_revisions.status is 'Trạng thái bản sửa';

comment on column public.chapter_revisions.created_at is 'Thời điểm gửi';

comment on column public.chapter_revisions.decided_at is 'Thời điểm quyết định';

create table public.chapter_translations (

    id               uuid primary key default gen_random_uuid(),

chapter_id         uuid not null references public.chapters(id) on delete cascade,

target_lang        public.lang not null default 'vi' check (target_lang = 'vi'),

source_hash        bytea not null,

glossary_fingerprint text not null default '' check (char_length(glossary_fingerprint) <= 200),

provider           public.ai_provider,

model              text check (char_length(model) <= 100),

status             public.translation_status not null default 'processing',

title              text check (char_length(title) <= 300),

paragraphs         jsonb not null default '{}'

                   check (jsonb_typeof(paragraphs) = 'object' and pg_column_size(paragraphs) <=

600000),

total_paragraphs   int not null check (total_paragraphs > 0),

is_canonical       boolean not null default false,

requested_by       uuid references public.profiles(id) on delete set null,

lease_until        timestamptz,

created_at         timestamptz not null default now(),

updated_at         timestamptz not null default now(),

completed_at       timestamptz,

    check (not is_canonical or status = 'done')

);

comment on table public.chapter_translations is 'Bản dịch tiếng Việt của chương; mỗi lần dịch lại tạo

một dòng mới';

comment on column public.chapter_translations.id is 'Mã bản dịch';

comment on column public.chapter_translations.chapter_id is 'Chương';

comment on column public.chapter_translations.target_lang is 'Ngôn ngữ đích (chỉ vi)';

comment on column public.chapter_translations.source_hash is 'content_hash của chương lúc dịch; khác

hash hiện tại nghĩa là bản dịch của phiên bản cũ';

comment on column public.chapter_translations.glossary_fingerprint is 'Dấu phiên bản các bảng thuật ngữ

đã dùng, ví dụ n12-g4-x7';

comment on column public.chapter_translations.provider is 'Nhà cung cấp; human khi đoạn được người sửa

tay';

comment on column public.chapter_translations.model is 'Model đã dùng';

comment on column public.chapter_translations.status is 'Trạng thái';

comment on column public.chapter_translations.title is 'Tiêu đềchương đã dịch';

comment on column public.chapter_translations.paragraphs is 'Đoạn đã dịch dạng {"chỉ sốđoạn gốc": "văn

bản"}';

comment on column public.chapter_translations.total_paragraphs is 'Tổng sốđoạn của bản gốc';

comment on column public.chapter_translations.is_canonical is 'Bản dịch chính đang hiển thị (tối đa một

bản mỗi chương)';

comment on column public.chapter_translations.requested_by is 'Người yêu cầu dịch';

comment on column public.chapter_translations.lease_until is 'Hạn giữ khóa dịch; quá hạn thì người khác

được dịch tiếp';

comment on column public.chapter_translations.created_at is 'Thời điểm tạo';

comment on column public.chapter_translations.updated_at is 'Thời điểm lưu đoạn gần nhất';

comment on column public.chapter_translations.completed_at is 'Thời điểm hoàn tất';

create table public.translation_feedback (

    id             uuid primary key default gen_random_uuid(),

translation_id uuid not null references public.chapter_translations(id) on delete cascade,

user_id           uuid references public.profiles(id) on delete set null,

paragraph_index int not null check (paragraph_index >= 0),

message           text not null check (char_length(message) between 1 and 500),

status            public.feedback_status not null default 'open',

handled_by        uuid references public.profiles(id) on delete set null,

created_at        timestamptz not null default now(),

handled_at        timestamptz

);

comment on table public.translation_feedback is 'Báo lỗi bản dịch theo đoạn';

comment on column public.translation_feedback.id is 'Mã báo lỗi';

comment on column public.translation_feedback.translation_id is 'Bản dịch';

comment on column public.translation_feedback.user_id is 'Người báo';

comment on column public.translation_feedback.paragraph_index is 'Chỉ sốđoạn gốc';

comment on column public.translation_feedback.message is 'Nội dung góp ý';

comment on column public.translation_feedback.status is 'Trạng thái xửlý';

comment on column public.translation_feedback.handled_by is 'Chủ truyện hoặc kiểm duyệt viên xửlý';

comment on column public.translation_feedback.created_at is 'Thời điểm báo';

comment on column public.translation_feedback.handled_at is 'Thời điểm xửlý';

-- ---------------------------------------------------------------------

-- Bảng thuật ngữ

-- ---------------------------------------------------------------------

create table public.glossaries (

    id          uuid primary key default gen_random_uuid(),

    scope       public.glossary_scope not null,

novel_id uuid references public.novels(id) on delete cascade,

genre_id smallint references public.genres(id) on delete cascade,

source_lang public.lang not null check (source_lang <> 'vi'),

version       int not null default 1 check (version > 0),

created_at timestamptz not null default now(),

updated_at timestamptz not null default now(),

    check ((scope = 'novel' and novel_id is not null and genre_id is null)

        or (scope = 'genre' and genre_id is not null and novel_id is null)

          or (scope = 'global' and novel_id is null and genre_id is null))
);
comment on table public.glossaries is 'Bảng thuật ngữ theo phạm vi truyện, thểloại hoặc dùng chung';
comment on column public.glossaries.id is 'Mã bảng thuật ngữ';
comment on column public.glossaries.scope is 'Phạm vi';
comment on column public.glossaries.novel_id is 'Truyện (khi scope = novel); chủ truyện là người quản
lý';
comment on column public.glossaries.genre_id is 'Thểloại (khi scope = genre)';
comment on column public.glossaries.source_lang is 'Ngôn ngữ nguồn của thuật ngữ';
comment on column public.glossaries.version is 'Tăng khi thuật ngữ đã duyệt thay đổi';
comment on column public.glossaries.created_at is 'Thời điểm tạo';
comment on column public.glossaries.updated_at is 'Thời điểm thay đổi gần nhất';

create table public.glossary_terms (

    id             uuid primary key default gen_random_uuid(),

glossary_id        uuid not null references public.glossaries(id) on delete cascade,

source_term        text not null check (char_length(source_term) between 1 and 100),

target_term        text not null check (char_length(target_term) between 1 and 100),

term_type          public.term_type not null default 'other',

aliases            text[] not null default '{}' check (cardinality(aliases) <= 10),

status             public.term_status not null default 'proposed',

replaces_term_id uuid references public.glossary_terms(id) on delete set null,

proposed_by        uuid references public.profiles(id) on delete set null,

decided_by         uuid references public.profiles(id) on delete set null,

note               text check (char_length(note) <= 300),

priority           smallint not null default 50 check (priority between 0 and 100),

created_at         timestamptz not null default now(),

decided_at         timestamptz

);

comment on table public.glossary_terms is 'Thuật ngữ; mỗi thuật ngữ gốc có tối đa một bản approved

trong một bảng';

comment on column public.glossary_terms.id is 'Mã thuật ngữ';

comment on column public.glossary_terms.glossary_id is 'Bảng thuật ngữ';

comment on column public.glossary_terms.source_term is 'Thuật ngữ gốc (chuẩn hóa NFC)';

comment on column public.glossary_terms.target_term is 'Bản dịch chuẩn';

comment on column public.glossary_terms.term_type is 'Loại thuật ngữ';

comment on column public.glossary_terms.aliases is 'Biến thể, tên gọi tắt';

comment on column public.glossary_terms.status is 'proposed, approved, rejected, superseded (bị bản mới

thay)';

comment on column public.glossary_terms.replaces_term_id is 'Thuật ngữ đã duyệt mà đềxuất này muốn

thay';

comment on column public.glossary_terms.proposed_by is 'Người đềxuất (null nếu do AI gợi ý)';

comment on column public.glossary_terms.decided_by is 'Người duyệt hoặc từ chối';

comment on column public.glossary_terms.note is 'Ghi chú';

comment on column public.glossary_terms.priority is 'Ưu tiên khi khớp trùng (0 đến 100)';

comment on column public.glossary_terms.created_at is 'Thời điểm tạo';

comment on column public.glossary_terms.decided_at is 'Thời điểm quyết định';

-- ---------------------------------------------------------------------

-- Cá nhân: lịch sử đọc, yêu thích, dấu trang, đánh giá

-- ---------------------------------------------------------------------

create table public.reading_progress (

user_id            uuid not null references public.profiles(id) on delete cascade,

novel_id           uuid not null references public.novels(id) on delete cascade,

chapter_id         uuid not null,

paragraph_index int not null default 0 check (paragraph_index >= 0),

    percent        real not null default 0 check (percent between 0 and 1),

client_ts          timestamptz not null,

updated_at         timestamptz not null default now(),

    primary key (user_id, novel_id),

    foreign key (chapter_id, novel_id) references public.chapters(id, novel_id) on delete cascade

);

comment on table public.reading_progress is 'Lịch sửvà vị trí đọc gần nhất của mỗi truyện';

comment on column public.reading_progress.user_id is 'Người đọc';

comment on column public.reading_progress.novel_id is 'Truyện';

comment on column public.reading_progress.chapter_id is 'Chương đang đọc (phải thuộc truyện)';

comment on column public.reading_progress.paragraph_index is 'Chỉ sốđoạn của bản gốc';

comment on column public.reading_progress.percent is 'Phần trăm đã đọc của chương';

comment on column public.reading_progress.client_ts is 'Thời điểm phía trình duyệt, đã kẹp không vượt

quá giờ máy chủ';

comment on column public.reading_progress.updated_at is 'Giờ máy chủ khi ghi';

create table public.favorites (

user_id            uuid not null references public.profiles(id) on delete cascade,

novel_id           uuid not null references public.novels(id) on delete cascade,

notify_new_chapter boolean not null default true,

created_at         timestamptz not null default now(),

    primary key (user_id, novel_id)

);

comment on table public.favorites is 'Truyện yêu thích';

comment on column public.favorites.user_id is 'Người dùng';

comment on column public.favorites.novel_id is 'Truyện';

comment on column public.favorites.notify_new_chapter is 'Nhận thông báo chương mới';
comment on column public.favorites.created_at is 'Thời điểm thêm';

create table public.bookmarks (

    id      uuid primary key default gen_random_uuid(),

user_id     uuid not null references public.profiles(id) on delete cascade,

novel_id    uuid not null,

chapter_id  uuid not null,

paragraph_index int not null check (paragraph_index >= 0),

excerpt     text not null check (char_length(excerpt) between 1 and 80),

note        text check (char_length(note) <= 300),

created_at  timestamptz not null default now(),

    foreign key (chapter_id, novel_id) references public.chapters(id, novel_id) on delete cascade

);

comment on table public.bookmarks is 'Dấu trang tại một đoạn của chương';

comment on column public.bookmarks.id is 'Mã dấu trang';

comment on column public.bookmarks.user_id is 'Người dùng';

comment on column public.bookmarks.novel_id is 'Truyện';

comment on column public.bookmarks.chapter_id is 'Chương (phải thuộc truyện)';

comment on column public.bookmarks.paragraph_index is 'Chỉ sốđoạn của bản gốc';

comment on column public.bookmarks.excerpt is 'Trích 80 ký tự đầu của đoạn đểdò lại khi chương được

sửa';

comment on column public.bookmarks.note is 'Ghi chú';

comment on column public.bookmarks.created_at is 'Thời điểm tạo';

create table public.novel_ratings (

    id      uuid not null default gen_random_uuid() unique,

user_id     uuid not null references public.profiles(id) on delete cascade,

novel_id    uuid not null references public.novels(id) on delete cascade,

score       smallint not null check (score between 1 and 5),

review      text check (char_length(review) <= 1000),

moderation_status public.moderation_status not null default 'approved' check (moderation_status <>

'draft'),

created_at  timestamptz not null default now(),

updated_at  timestamptz not null default now(),

    primary key (user_id, novel_id)

);

comment on table public.novel_ratings is 'Đánh giá truyện 1 đến 5 sao kèm nhận xét ngắn, mỗi người một

lượt';

comment on column public.novel_ratings.id is 'Mã đánh giá (dùng làm target_id khi báo cáo, kiểm duyệt)';

comment on column public.novel_ratings.user_id is 'Người đánh giá';

comment on column public.novel_ratings.novel_id is 'Truyện';

comment on column public.novel_ratings.score is 'Điểm 1 đến 5';

comment on column public.novel_ratings.review is 'Nhận xét';

comment on column public.novel_ratings.moderation_status is 'approved, rejected (bị ẩn) hoặc flagged';

comment on column public.novel_ratings.created_at is 'Thời điểm tạo';

comment on column public.novel_ratings.updated_at is 'Thời điểm sửa';

-- ---------------------------------------------------------------------

-- Bình luận, thông báo

-- ---------------------------------------------------------------------

create table public.stickers (

    id      int generated always as identity primary key,

pack        text not null check (char_length(pack) between 1 and 50),

name        text not null check (char_length(name) between 1 and 50),

storage_path text not null check (char_length(storage_path) <= 300),

is_active boolean not null default true,

sort_order smallint not null default 0,

    unique (pack, name)

);

comment on table public.stickers is 'Nhãn dán của hệ thống';

comment on column public.stickers.id is 'Mã nhãn dán';

comment on column public.stickers.pack is 'Bộ nhãn dán';

comment on column public.stickers.name is 'Tên';

comment on column public.stickers.storage_path is 'Đường dẫn trong bucket stickers';

comment on column public.stickers.is_active is 'Đang dùng';

comment on column public.stickers.sort_order is 'Thứ tự';

create table public.comments (

    id      uuid primary key default gen_random_uuid(),

novel_id    uuid not null references public.novels(id) on delete cascade,

chapter_id  uuid,

parent_id   uuid references public.comments(id) on delete cascade,

user_id     uuid references public.profiles(id) on delete set null,

    body    text check (char_length(body) <= 2000),

gif         jsonb check (gif is null or (

                         jsonb_typeof(gif) = 'object' and pg_column_size(gif) <= 1024

                         and gif->>'provider' = 'giphy'

                         and gif->>'id' ~ '^[A-Za-z0-9]{1,64}$'

                         and gif->>'url' ~ '^https://media[0-9]*\.giphy\.com/')),

sticker_id  int references public.stickers(id) on delete set null,

is_spoiler  boolean not null default false,

moderation_status public.moderation_status not null default 'approved' check (moderation_status <>

'draft'),

reply_count         int not null default 0 check (reply_count >= 0),

reaction_counts jsonb not null default '{}' check (jsonb_typeof(reaction_counts) = 'object'),

reaction_total int not null default 0 check (reaction_total >= 0),

created_at          timestamptz not null default now(),

edited_at           timestamptz,

deleted_at          timestamptz,

    foreign key (chapter_id, novel_id) references public.chapters(id, novel_id) on delete cascade,

    check (num_nonnulls(gif, sticker_id) <= 1),

    check (deleted_at is not null or body is not null or gif is not null or sticker_id is not null)

);

comment on table public.comments is 'Bình luận cấp truyện (chapter_id null) hoặc cấp chương; trả lời

một cấp';

comment on column public.comments.id is 'Mã bình luận';

comment on column public.comments.novel_id is 'Truyện';

comment on column public.comments.chapter_id is 'Chương (null là bình luận cấp truyện)';

comment on column public.comments.parent_id is 'Bình luận gốc (null là bình luận gốc)';

comment on column public.comments.user_id is 'Người viết (null khi tài khoản đã xóa)';

comment on column public.comments.body is 'Nội dung chữ, có emoji Unicode, đã chuẩn hóa NFC';

comment on column public.comments.gif is 'GIF GIPHY: {provider, id, url, width, height, title}';

comment on column public.comments.sticker_id is 'Nhãn dán đính kèm';

comment on column public.comments.is_spoiler is 'Có tiết lộ nội dung';

comment on column public.comments.moderation_status is 'approved, flagged (bị báo cáo, ẩn chờ xem),

rejected (bị ẩn)';

comment on column public.comments.reply_count is 'Sốtrả lời còn hiển thị (trigger)';

comment on column public.comments.reaction_counts is 'Sốbiểu cảm theo loại, ví dụ {"like": 3}

(trigger)';

comment on column public.comments.reaction_total is 'Tổng biểu cảm (trigger)';

comment on column public.comments.created_at is 'Thời điểm tạo';

comment on column public.comments.edited_at is 'Thời điểm sửa gần nhất';

comment on column public.comments.deleted_at is 'Xóa mềm; nội dung bị xóa, dòng giữ lại nếu có trả lời';

create table public.comment_reactions (
   comment_id uuid not null references public.comments(id) on delete cascade,
   user_id uuid not null references public.profiles(id) on delete cascade,
   reaction public.reaction_type not null,
   created_at timestamptz not null default now(),
   primary key (comment_id, user_id)

);
comment on table public.comment_reactions is 'Biểu cảm trên bình luận, mỗi người một biểu cảm';
comment on column public.comment_reactions.comment_id is 'Bình luận';
comment on column public.comment_reactions.user_id is 'Người thả';
comment on column public.comment_reactions.reaction is 'Loại biểu cảm';
comment on column public.comment_reactions.created_at is 'Thời điểm thả hoặc đổi';

create table public.notifications (

    id       bigint generated always as identity primary key,

user_id uuid not null references public.profiles(id) on delete cascade,

    type     public.notification_type not null,

actor_id uuid references public.profiles(id) on delete set null,

novel_id uuid references public.novels(id) on delete cascade,

chapter_id uuid references public.chapters(id) on delete cascade,

comment_id uuid references public.comments(id) on delete cascade,

    data     jsonb not null default '{}' check (jsonb_typeof(data) = 'object' and pg_column_size(data)

<= 2048),

read_at timestamptz,

created_at timestamptz not null default now()

);

comment on table public.notifications is 'Thông báo trong ứng dụng; không chứa nội dung bình luận';

comment on column public.notifications.id is 'Mã thông báo';

comment on column public.notifications.user_id is 'Người nhận';

comment on column public.notifications.type is 'Loại thông báo';

comment on column public.notifications.actor_id is 'Người gây ra sự kiện';

comment on column public.notifications.novel_id is 'Truyện liên quan';

comment on column public.notifications.chapter_id is 'Chương liên quan';

comment on column public.notifications.comment_id is 'Bình luận liên quan';

comment on column public.notifications.data is 'Dữ liệu hiển thị (sốđếm khi gộp, lý do...)';

comment on column public.notifications.read_at is 'Thời điểm đã đọc';

comment on column public.notifications.created_at is 'Thời điểm tạo hoặc cập nhật gộp gần nhất';

create table public.announcements (

    id       uuid primary key default gen_random_uuid(),

title        text not null check (char_length(title) between 1 and 200),

    body     text check (char_length(body) <= 2000),

    level    public.announcement_level not null default 'info',

starts_at timestamptz not null default now(),

ends_at timestamptz,

created_by uuid references public.profiles(id) on delete set null,

created_at timestamptz not null default now(),

    check (ends_at is null or ends_at > starts_at)

);

comment on table public.announcements is 'Thông báo hệ thống hiển thị dạng banner cho mọi người';
comment on column public.announcements.id is 'Mã thông báo';
comment on column public.announcements.title is 'Tiêu đề';
comment on column public.announcements.body is 'Nội dung';
comment on column public.announcements.level is 'Mức độ';
comment on column public.announcements.starts_at is 'Bắt đầu hiển thị';
comment on column public.announcements.ends_at is 'Kết thúc hiển thị';
comment on column public.announcements.created_by is 'Quản trị viên tạo';
comment on column public.announcements.created_at is 'Thời điểm tạo';

-- ---------------------------------------------------------------------

-- Kiểm duyệt, báo cáo, bản quyền

-- ---------------------------------------------------------------------

create table public.reports (

    id        uuid primary key default gen_random_uuid(),

reporter_id   uuid references public.profiles(id) on delete set null,

target_type   public.target_type not null,

target_id     uuid not null,

reason        public.report_reason not null,

detail        text check (char_length(detail) <= 1000),

weight        smallint not null default 1 check (weight between 0 and 3),

status        public.report_status not null default 'open',

handled_by    uuid references public.profiles(id) on delete set null,

resolution_note text check (char_length(resolution_note) <= 500),

created_at    timestamptz not null default now(),

handled_at    timestamptz

);

comment on table public.reports is 'Báo cáo vi phạm của thành viên';

comment on column public.reports.id is 'Mã báo cáo';

comment on column public.reports.reporter_id is 'Người báo cáo';

comment on column public.reports.target_type is 'Loại đối tượng';

comment on column public.reports.target_id is 'Mã đối tượng';

comment on column public.reports.reason is 'Lý do';

comment on column public.reports.detail is 'Mô tả thêm';

comment on column public.reports.weight is 'Trọng sốtheo độ tin cậy và tuổi tài khoản người báo cáo (0

đến 3)';

comment on column public.reports.status is 'Trạng thái xửlý';

comment on column public.reports.handled_by is 'Kiểm duyệt viên xửlý';

comment on column public.reports.resolution_note is 'Ghi chú xửlý';

comment on column public.reports.created_at is 'Thời điểm báo cáo';

comment on column public.reports.handled_at is 'Thời điểm xửlý';

create table public.moderation_queue (

    id        uuid primary key default gen_random_uuid(),

target_type   public.target_type not null,

target_id     uuid not null,

revision_id   uuid,

content_hash bytea,

    source    public.queue_source not null,

priority      smallint not null default 0 check (priority between 0 and 9),

auto_result   jsonb check (auto_result is null or jsonb_typeof(auto_result) = 'object'),

auto_decision public.auto_decision,

status        public.queue_status not null default 'pending',

reviewer_id   uuid references public.profiles(id) on delete set null,

decision_reason text check (char_length(decision_reason) <= 500),

appeal_of     uuid references public.moderation_queue(id) on delete set null,

appeal_message text check (char_length(appeal_message) <= 1000),

created_at    timestamptz not null default now(),

decided_at    timestamptz

);

comment on table public.moderation_queue is 'Hàng chờ kiểm duyệt (tự động và thủ công)';

comment on column public.moderation_queue.id is 'Mã mục';

comment on column public.moderation_queue.target_type is 'Loại đối tượng';

comment on column public.moderation_queue.target_id is 'Mã đối tượng';

comment on column public.moderation_queue.revision_id is 'Bản sửa cần duyệt (novel_revisions hoặc

chapter_revisions)';

comment on column public.moderation_queue.content_hash is 'Hash nội dung lúc gửi; quyết định bị từ chối

nếu nội dung đã đổi';

comment on column public.moderation_queue.source is 'Nguồn: gửi duyệt, bản sửa, báo cáo, AI gắn cờ,

kháng nghị';

comment on column public.moderation_queue.priority is 'Ưu tiên 0 đến 9 (kháng nghị, báo cáo cao hơn)';

comment on column public.moderation_queue.auto_result is 'Kết quả phân loại AI {category, severity,

reason}';

comment on column public.moderation_queue.auto_decision is 'Đềxuất của bộ kiểm duyệt tự động';

comment on column public.moderation_queue.status is 'Trạng thái';

comment on column public.moderation_queue.reviewer_id is 'Người quyết định (null nếu tự động)';

comment on column public.moderation_queue.decision_reason is 'Lý do quyết định';

comment on column public.moderation_queue.appeal_of is 'Mục bị kháng nghị';

comment on column public.moderation_queue.appeal_message is 'Lời kháng nghị của tác giả';

comment on column public.moderation_queue.created_at is 'Thời điểm tạo';

comment on column public.moderation_queue.decided_at is 'Thời điểm quyết định';

create table public.takedown_requests (

    id             uuid primary key default gen_random_uuid(),

claimant_name text not null check (char_length(claimant_name) between 1 and 200),

claimant_email extensions.citext not null check (char_length(claimant_email::text) <= 320),

target_url       text not null check (char_length(target_url) <= 500),

novel_id         uuid references public.novels(id) on delete set null,

description text not null check (char_length(description) between 1 and 5000),

sworn            boolean not null check (sworn),

status           public.report_status not null default 'open',

handled_by       uuid references public.profiles(id) on delete set null,

resolution_note text check (char_length(resolution_note) <= 1000),

created_at       timestamptz not null default now(),

handled_at       timestamptz

);

comment on table public.takedown_requests is 'Yêu cầu gỡ nội dung vi phạm bản quyền, gửi công khai

không cần tài khoản';

comment on column public.takedown_requests.id is 'Mã yêu cầu';

comment on column public.takedown_requests.claimant_name is 'Tên người hoặc tổchức sở hữu quyền';

comment on column public.takedown_requests.claimant_email is 'Email liên hệ (dữ liệu cá nhân, chỉ kiểm

duyệt viên xem)';

comment on column public.takedown_requests.target_url is 'Đường dẫn nội dung bị khiếu nại';

comment on column public.takedown_requests.novel_id is 'Truyện liên quan (do kiểm duyệt viên xác định)';

comment on column public.takedown_requests.description is 'Mô tả quyền sở hữu và nội dung vi phạm';

comment on column public.takedown_requests.sworn is 'Người gửi cam kết thông tin là đúng';

comment on column public.takedown_requests.status is 'Trạng thái';

comment on column public.takedown_requests.handled_by is 'Người xửlý';

comment on column public.takedown_requests.resolution_note is 'Kết quả xửlý';

comment on column public.takedown_requests.created_at is 'Thời điểm gửi';

comment on column public.takedown_requests.handled_at is 'Thời điểm xửlý';

-- ---------------------------------------------------------------------

-- AI, cấu hình

-- ---------------------------------------------------------------------

create table public.ai_usage (

    id           bigint generated always as identity primary key,

user_id     uuid references public.profiles(id) on delete set null,

feature          public.ai_feature not null,

provider         public.ai_provider not null,

model       text not null check (char_length(model) <= 100),

input_tokens int not null default 0 check (input_tokens >= 0),

output_tokens int not null default 0 check (output_tokens >= 0),

latency_ms int check (latency_ms >= 0),

status           public.ai_call_status not null,

created_at timestamptz not null default now()

);

comment on table public.ai_usage is 'Nhật ký từng lần gọi AI (không lưu nội dung), giữ 6 tháng';

comment on column public.ai_usage.id is 'Mã bản ghi';

comment on column public.ai_usage.user_id is 'Người dùng liên quan (null nếu là việc hệ thống)';

comment on column public.ai_usage.feature is 'Chức năng';

comment on column public.ai_usage.provider is 'Nhà cung cấp';

comment on column public.ai_usage.model is 'Model';

comment on column public.ai_usage.input_tokens is 'Token đầu vào';

comment on column public.ai_usage.output_tokens is 'Token đầu ra';

comment on column public.ai_usage.latency_ms is 'Độ trễ';

comment on column public.ai_usage.status is 'Kết quả';

comment on column public.ai_usage.created_at is 'Thời điểm gọi';

create table public.ai_usage_daily (

    day          date not null,

feature          public.ai_feature not null,

provider         public.ai_provider not null,

model       text not null,

calls            int not null default 0,

failures         int not null default 0,

input_tokens bigint not null default 0,

output_tokens bigint not null default 0,

    primary key (day, feature, provider, model)

);

comment on table public.ai_usage_daily is 'Tổng hợp gọi AI theo ngày, giữ lâu dài';

comment on column public.ai_usage_daily.day is 'Ngày (giờ Việt Nam)';

comment on column public.ai_usage_daily.feature is 'Chức năng';

comment on column public.ai_usage_daily.provider is 'Nhà cung cấp';

comment on column public.ai_usage_daily.model is 'Model';

comment on column public.ai_usage_daily.calls is 'Sốlần gọi';

comment on column public.ai_usage_daily.failures is 'Sốlần lỗi';

comment on column public.ai_usage_daily.input_tokens is 'Tổng token đầu vào';

comment on column public.ai_usage_daily.output_tokens is 'Tổng token đầu ra';

create table public.app_config (

    key     text primary key check (key ~ '^[a-z0-9_.]{1,100}$'),

    value   jsonb not null,

is_public boolean not null default false,

   updated_by uuid references public.profiles(id) on delete set null,
   updated_at timestamptz not null default now()
);
comment on table public.app_config is 'Cấu hình hệ thống (nguồn duy nhất cho nhà cung cấp AI, hạn mức,
tính năng)';
comment on column public.app_config.key is 'Khóa cấu hình';
comment on column public.app_config.value is 'Giá trị';
comment on column public.app_config.is_public is 'Trình duyệt được đọc';
comment on column public.app_config.updated_by is 'Người sửa';
comment on column public.app_config.updated_at is 'Thời điểm sửa';

-- ---------------------------------------------------------------------

-- Bảng nội bộ (schema private, không mở qua API)

-- ---------------------------------------------------------------------

create table private.ai_quota_daily (

user_id uuid not null references public.profiles(id) on delete cascade,

feature public.ai_feature not null,

    day   date not null,

used int not null default 0 check (used >= 0),

    primary key (user_id, feature, day)

);

comment on table private.ai_quota_daily is 'Hạn mức đã dùng trong ngày (đơn vị: ký tự gốc)';

comment on column private.ai_quota_daily.user_id is 'Người dùng';

comment on column private.ai_quota_daily.feature is 'Chức năng';

comment on column private.ai_quota_daily.day is 'Ngày giờ Việt Nam';

comment on column private.ai_quota_daily.used is 'Đã dùng';

create table private.ai_quota_charges (

user_id uuid not null references public.profiles(id) on delete cascade,

chapter_id uuid not null references public.chapters(id) on delete cascade,

    day   date not null,

units     int not null check (units > 0),

translation_id uuid references public.chapter_translations(id) on delete set null,

created_at timestamptz not null default now(),

    primary key (user_id, chapter_id, day)

);

comment on table private.ai_quota_charges is 'Lần trừ hạn mức theo chương, bảo đảm mỗi chương chỉ trừ

một lần mỗi ngày và hoàn được';

comment on column private.ai_quota_charges.user_id is 'Người dùng';

comment on column private.ai_quota_charges.chapter_id is 'Chương';

comment on column private.ai_quota_charges.day is 'Ngày giờ Việt Nam';

comment on column private.ai_quota_charges.units is 'Sốký tự đã trừ';

comment on column private.ai_quota_charges.translation_id is 'Bản dịch tạo ra';

comment on column private.ai_quota_charges.created_at is 'Thời điểm trừ';

create table private.ai_budget_daily (

    day   date not null,

feature public.ai_feature not null,

units bigint not null default 0 check (units >= 0),

    primary key (day, feature)

);

comment on table private.ai_budget_daily is 'Sốlần gọi AI toàn hệ thống trong ngày, so với trần

ai.daily_call_budget';

comment on column private.ai_budget_daily.day is 'Ngày giờ Việt Nam';

comment on column private.ai_budget_daily.feature is 'Chức năng';

comment on column private.ai_budget_daily.units is 'Sốký tự đã dùng (dịch) hoặc sốlần gọi (kiểm

duyệt)';

create table private.rate_limit (

    key   text not null check (char_length(key) <= 200),

window_start timestamptz not null,

hits      int not null default 0,

    primary key (key, window_start)

);

comment on table private.rate_limit is 'Bộ đếm giới hạn tần suất theo cửa sổcốđịnh';

comment on column private.rate_limit.key is 'Khóa, ví dụ comment:{user_id}, search:{ip_hash}';

comment on column private.rate_limit.window_start is 'Đầu cửa sổ';

comment on column private.rate_limit.hits is 'Sốlần trong cửa sổ';

create table private.idempotency_keys (

user_id uuid not null,

    key   text not null check (char_length(key) between 8 and 100),

response jsonb not null,

created_at timestamptz not null default now(),

    primary key (user_id, key)

);

comment on table private.idempotency_keys is 'Khóa Idempotency-Key và kết quả đã trả, xóa sau 24 giờ';

comment on column private.idempotency_keys.user_id is 'Người dùng';

comment on column private.idempotency_keys.key is 'Giá trị header Idempotency-Key';

comment on column private.idempotency_keys.response is 'Kết quả đã trả lần đầu';

comment on column private.idempotency_keys.created_at is 'Thời điểm tạo';

create table private.banned_terms (

    id  int generated always as identity primary key,

term    text not null unique check (char_length(term) between 1 and 200),

match_type text not null default 'word' check (match_type in ('word','substring','regex')),

severity text not null default 'block' check (severity in ('block','review')),

created_at timestamptz not null default now()

);

comment on table private.banned_terms is 'Danh sách từ cấm cho bộ lọc nhanh';

comment on column private.banned_terms.id is 'Mã';

comment on column private.banned_terms.term is 'Từ hoặc mẫu';

comment on column private.banned_terms.match_type is 'Cách so khớp';

comment on column private.banned_terms.severity is 'block: chặn ngay; review: cho qua nhưng đưa vào hàng

chờ';

comment on column private.banned_terms.created_at is 'Thời điểm thêm';

create table private.audit_log (

    id  bigint generated always as identity primary key,

actor_id uuid,

action  text not null,

table_name text not null,

row_id  text,

old_data jsonb,

new_data jsonb,

created_at timestamptz not null default now()

);

comment on table private.audit_log is 'Nhật ký kiểm toán thao tác của kiểm duyệt viên, quản trị viên;

không có khóa ngoại đểgiữ lại sau khi xóa tài khoản';

comment on column private.audit_log.id is 'Mã';

comment on column private.audit_log.actor_id is 'Người thực hiện (lấy từ app.actor_id)';

comment on column private.audit_log.action is 'INSERT, UPDATE, DELETE';

comment on column private.audit_log.table_name is 'Bảng';

comment on column private.audit_log.row_id is 'Khóa dòng';

comment on column private.audit_log.old_data is 'Dữ liệu cũ';

comment on column private.audit_log.new_data is 'Dữ liệu mới';

comment on column private.audit_log.created_at is 'Thời điểm';

-- ---------------------------------------------------------------------
-- Index
-- ---------------------------------------------------------------------
create unique index author_requests_one_pending on public.author_requests(user_id) where status =
'pending';
create index author_requests_reviewed_by_idx on public.author_requests(reviewed_by);
create index user_roles_granted_by_idx on public.user_roles(granted_by);

create index novels_search_idx on public.novels using gin (search_vector);
create index novels_title_original_trgm on public.novels using gin (title_original
extensions.gin_trgm_ops);
create index novels_uploader_idx on public.novels(uploader_id);
create index novels_published_idx on public.novels(published_at desc, id)

   where moderation_status = 'approved' and deleted_at is null and not author_hidden;
create index novels_featured_idx on public.novels(featured_until) where featured_until is not null;
create index novel_stats_latest_idx on public.novel_stats(latest_chapter_at desc, novel_id);
create index novel_stats_fav_idx on public.novel_stats(favorite_count desc, novel_id);
create index novel_stats_views_idx on public.novel_stats(views_7d desc, novel_id);
create index novel_stats_chapters_idx on public.novel_stats(chapter_count);
create index novel_genres_genre_idx on public.novel_genres(genre_id, novel_id);
create index novel_slug_history_novel_idx on public.novel_slug_history(novel_id);
create unique index novel_revisions_one_pending on public.novel_revisions(novel_id) where status =
'pending';
create index novel_revisions_proposed_by_idx on public.novel_revisions(proposed_by);

create index chapters_content_hash_idx on public.chapters(content_hash);
create index chapters_public_idx on public.chapters(novel_id, number)

   where moderation_status = 'approved' and deleted_at is null;
create unique index chapter_revisions_one_pending on public.chapter_revisions(chapter_id) where status =
'pending';
create index chapter_revisions_proposed_by_idx on public.chapter_revisions(proposed_by);

create unique index translations_one_canonical on public.chapter_translations(chapter_id, target_lang)
where is_canonical;
create unique index translations_one_processing on public.chapter_translations(chapter_id, target_lang)
where status = 'processing';
create index translations_requested_by_idx on public.chapter_translations(requested_by);
create index translations_lease_idx on public.chapter_translations(lease_until) where status =
'processing';
create index translation_feedback_translation_idx on public.translation_feedback(translation_id,
status);
create index translation_feedback_user_idx on public.translation_feedback(user_id);
create index translation_feedback_handled_by_idx on public.translation_feedback(handled_by);

create unique index glossaries_one_per_novel on public.glossaries(novel_id) where scope = 'novel';
create unique index glossaries_one_per_genre on public.glossaries(genre_id, source_lang) where scope =
'genre';
create unique index glossaries_one_global on public.glossaries(source_lang) where scope = 'global';

create unique index glossary_terms_one_approved on public.glossary_terms(glossary_id,
lower(source_term)) where status = 'approved';
create index glossary_terms_glossary_status_idx on public.glossary_terms(glossary_id, status);
create index glossary_terms_proposed_by_idx on public.glossary_terms(proposed_by);
create index glossary_terms_decided_by_idx on public.glossary_terms(decided_by);
create index glossary_terms_replaces_idx on public.glossary_terms(replaces_term_id);

create index reading_progress_user_idx on public.reading_progress(user_id, updated_at desc);
create index reading_progress_chapter_idx on public.reading_progress(chapter_id, novel_id);
create index reading_progress_novel_idx on public.reading_progress(novel_id);
create index favorites_user_idx on public.favorites(user_id, created_at desc);
create index favorites_notify_idx on public.favorites(novel_id) where notify_new_chapter;
create index bookmarks_user_idx on public.bookmarks(user_id, novel_id, created_at desc);
create index bookmarks_chapter_idx on public.bookmarks(chapter_id, novel_id);
create index novel_ratings_novel_idx on public.novel_ratings(novel_id, created_at desc) where
moderation_status = 'approved';

create index comments_chapter_new_idx on public.comments(chapter_id, created_at desc, id) where
parent_id is null;
create index comments_novel_new_idx on public.comments(novel_id, created_at desc, id) where chapter_id
is null and parent_id is null;
create index comments_chapter_top_idx on public.comments(chapter_id, reaction_total desc, id) where
parent_id is null;
create index comments_parent_idx on public.comments(parent_id, created_at);
create index comments_user_idx on public.comments(user_id, created_at desc);
create index comments_chapter_fk_idx on public.comments(chapter_id, novel_id);
create index comments_sticker_idx on public.comments(sticker_id);
create index comment_reactions_user_idx on public.comment_reactions(user_id);

create index notifications_user_idx on public.notifications(user_id, created_at desc);
create index notifications_unread_idx on public.notifications(user_id) where read_at is null;
create unique index notifications_merge_reaction on public.notifications(user_id, comment_id)

   where type = 'comment_reaction' and read_at is null;
create unique index notifications_merge_chapter on public.notifications(user_id, novel_id)

   where type = 'new_chapter' and read_at is null;
create unique index notifications_merge_novel_comment on public.notifications(user_id, novel_id)

   where type = 'novel_comment' and read_at is null;
create index notifications_actor_idx on public.notifications(actor_id);
create index notifications_novel_idx on public.notifications(novel_id);
create index notifications_chapter_idx on public.notifications(chapter_id);
create index notifications_comment_idx on public.notifications(comment_id);
create index notifications_created_idx on public.notifications(created_at);
create index announcements_active_idx on public.announcements(starts_at, ends_at);
create index announcements_created_by_idx on public.announcements(created_by);

create unique index reports_one_open on public.reports(reporter_id, target_type, target_id) where status
= 'open';
create index reports_queue_idx on public.reports(status, created_at);
create index reports_target_idx on public.reports(target_type, target_id);
create index reports_handled_by_idx on public.reports(handled_by);
-- R1: mỗi đối tượng một mục chờ cho nội dung hiện tại và một mục chờ cho mỗi bản sửa
create unique index moderation_one_pending on public.moderation_queue

   (target_type, target_id, (coalesce(revision_id, '00000000-0000-0000-0000-000000000000'::uuid))) where
status = 'pending';
create index moderation_pending_idx on public.moderation_queue(priority desc, created_at) where status =
'pending';
create index moderation_reviewer_idx on public.moderation_queue(reviewer_id);
create index moderation_appeal_idx on public.moderation_queue(appeal_of);
create index takedown_status_idx on public.takedown_requests(status, created_at);
create index takedown_novel_idx on public.takedown_requests(novel_id);
create index takedown_handled_by_idx on public.takedown_requests(handled_by);

create index ai_usage_user_idx on public.ai_usage(user_id, created_at desc);
create index ai_usage_created_brin on public.ai_usage using brin (created_at);
create index app_config_updated_by_idx on public.app_config(updated_by);
create index ai_quota_charges_chapter_idx on private.ai_quota_charges(chapter_id);
create index ai_quota_charges_translation_idx on private.ai_quota_charges(translation_id);

