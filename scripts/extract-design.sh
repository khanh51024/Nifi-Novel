#!/usr/bin/env bash
# Tách tài liệu thiết kế PDF thành file text theo chương để agent đọc từng phần
# (tiết kiệm token: không ai phải đọc cả PDF 206 trang).
# Cần: pdftotext (poppler). Chạy lại mỗi khi PDF đổi phiên bản:
#   bash scripts/extract-design.sh [docs/Nifi-Novel-Thiet-ke-v6.pdf]
# Nếu đổi phiên bản PDF: kiểm tra lại số trang bắt đầu mỗi chương bên dưới.
set -euo pipefail
cd "$(dirname "$0")/.."
PDF="${1:-docs/Nifi-Novel-Thiet-ke-v6.pdf}"
OUT=docs/design
mkdir -p "$OUT/sql"

# prose: layout giữ cột bảng; gom khoảng trắng dài thành " | " để bảng còn đọc được
prose() { # <first> <last> <file>
  pdftotext -enc UTF-8 -layout -f "$1" -l "$2" "$PDF" - \
    | tr -d '\f' \
    | sed -E 's/^[[:space:]]+//; s/[[:space:]]{3,}/ | /g; s/[[:space:]]+$//' \
    | grep -vE '^[0-9]{1,3}$' \
    | cat -s > "$OUT/$3"
}

# sql: trích cả Phụ lục B một lần rồi tách theo tiêu đề "B.n. 0x_ten.sql"
# (tránh trùng/mất đoạn ở trang chứa 2 file). Giữ thụt lề, bỏ số trang.
sql_all() { # <first> <last>
  pdftotext -enc UTF-8 -layout -f "$1" -l "$2" "$PDF" - \
    | tr -d '\f' \
    | grep -vE '^[[:space:]]*[0-9]{1,3}[[:space:]]*$' \
    | cat -s \
    | awk -v out="$OUT/sql" -v pdf="$PDF" '
        /^B\.[0-9]\. [0-9]+_[a-z0-9_]+\.sql[[:space:]]*$/ {
          sec = $1; gsub(/\./, "", sec)          # "B.1." -> "B1"
          f = out "/" sec "_" $2
          print "-- RAW EXTRACT Phụ lục " $1 " " $2 " từ " pdf > f
          print "-- Dòng dài có thể bị PDF ngắt xuống dòng; đối chiếu PDF trước khi đưa vào supabase/migrations." > f
          next
        }
        f { print > f }'
}

prose 9   12  01-gioi-thieu.txt
prose 13  37  02-chuc-nang-use-case.txt
prose 38  51  03-kien-truc-luong-thuat-toan.txt
prose 52  57  04-dich-ai-thuat-ngu.txt
prose 58  59  05-web-speech-tts.txt
prose 60  69  06-giao-dien-component.txt
prose 70  77  07-api.txt
prose 78  120 08-co-so-du-lieu.txt
prose 121 125 09-bao-mat.txt
prose 125 127 10-hieu-nang.txt
prose 127 129 11-trien-khai-van-hanh.txt
prose 129 132 12-chat-luong-loi-test-a11y-i18n.txt
prose 132 135 13-lo-trinh-chatbot.txt
prose 136 146 A-ra-soat-viec-con-lai.txt
prose 201 210 C-tai-lieu-tham-khao.txt

rm -f "$OUT"/sql/*.sql
sql_all 146 200

wc -l "$OUT"/*.txt "$OUT"/sql/*.sql
