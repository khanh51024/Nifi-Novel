#!/usr/bin/env bash
# Thử sao lưu + khôi phục với Supabase LOCAL (thiết kế §11.4 "đã thử khôi phục"). Không bao giờ chạm cloud.
#   1. dump dữ liệu DB local (supabase db dump --data-only --use-copy) + đếm hàng mọi bảng có trong bản dump
#   2. supabase db reset --no-seed (xóa sạch, chạy lại migration)
#   3. TRUNCATE các bảng có trong bản dump (bỏ dữ liệu do migration chèn), nạp bản dump với session_replication_role=replica
#   4. đếm lại và so sánh — khác nhau → exit 1
# Kết thúc: DB local có lại đúng dữ liệu trước khi chạy (file Storage không nằm trong DB và không bị đụng).
# Dùng: bash scripts/ops/restore-check.sh [--keep]   (--keep: giữ thư mục tạm chứa bản dump để xem)
# Trong CI (backup.yml) cùng logic được dùng với bản dump tải từ cloud: đặt DUMP_FILE=<data.sql> để bỏ bước 1.
set -euo pipefail

DB_CONTAINER="${DB_CONTAINER:-supabase_db_nifinovel}"
KEEP=0; [[ "${1:-}" == "--keep" ]] && KEEP=1
WORK="$(mktemp -d "${TMPDIR:-/tmp}/restore-check.XXXXXX")"
# Lỗi sau bước reset → DB local đã bị xóa: luôn giữ bản dump để nạp lại thủ công (hoặc `pnpm db:reset` để về seed).
cleanup() {
  local rc=$?
  if [[ $KEEP == 1 || $rc != 0 ]]; then echo "Giữ thư mục tạm (bản dump ở data.sql): $WORK"; else rm -rf "$WORK"; fi
}
trap cleanup EXIT

psql_db() { MSYS_NO_PATHCONV=1 docker exec -i "$DB_CONTAINER" psql -U "${DB_USER:-supabase_admin}" -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

# Danh sách bảng có dữ liệu trong bản dump: dòng `COPY "schema"."table" (...) FROM stdin;`
tables_in_dump() { grep -oE '^COPY "[^"]+"\."[^"]+"' "$1" | sed -E 's/^COPY //' | sort -u; }

count_rows() { # $1 = file danh sách bảng → in "bảng<TAB>số hàng"
  local sql=""
  while IFS= read -r t; do sql+="select '$t', count(*) from $t union all "; done <"$1"
  [[ -z "$sql" ]] && return 0
  printf '%s' "${sql% union all };" | psql_db -F $'\t' | sort
}

if [[ -n "${DUMP_FILE:-}" ]]; then
  cp "$DUMP_FILE" "$WORK/data.sql"
  echo "1/4 dùng bản dump có sẵn: $DUMP_FILE"
else
  echo "1/4 dump dữ liệu DB local…"
  pnpm exec supabase db dump --data-only --use-copy -f "$WORK/data.sql" >/dev/null
fi
tables_in_dump "$WORK/data.sql" >"$WORK/tables.txt"
echo "    $(wc -l <"$WORK/tables.txt") bảng có trong bản dump, $(wc -c <"$WORK/data.sql") byte"
if [[ -z "${DUMP_FILE:-}" ]]; then
  count_rows "$WORK/tables.txt" >"$WORK/before.tsv"
else
  # Đếm từ chính bản dump: số dòng giữa COPY … và \.
  awk '/^COPY "/{split($2,a," "); t=a[1]; n=0; on=1; next} on&&/^\\\.$/{print t"\t"n; on=0; next} on{n++}' \
    "$WORK/data.sql" | sort >"$WORK/before.tsv"
fi

echo "2/4 reset DB local (migration, không seed)…"
pnpm exec supabase db reset --no-seed >/dev/null 2>&1

echo "3/4 khôi phục dữ liệu…"
{
  echo "set session_replication_role = replica;"
  echo "truncate $(paste -sd, "$WORK/tables.txt") cascade;"
  cat "$WORK/data.sql"
} | psql_db --single-transaction >/dev/null

echo "4/4 so sánh số hàng…"
count_rows "$WORK/tables.txt" >"$WORK/after.tsv"
if diff -u "$WORK/before.tsv" "$WORK/after.tsv" >"$WORK/diff.txt"; then
  total=$(awk -F'\t' '{s+=$2} END{print s+0}' "$WORK/after.tsv")
  echo "ĐẠT: $(wc -l <"$WORK/after.tsv") bảng, $total hàng khớp trước/sau khôi phục."
else
  echo "LỖI: số hàng lệch sau khôi phục:"; head -n 40 "$WORK/diff.txt"; exit 1
fi
