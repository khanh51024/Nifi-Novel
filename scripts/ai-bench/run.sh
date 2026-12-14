#!/usr/bin/env bash
# P3-06: đo trên Supabase LOCAL. Server đã chạy sẵn ở $BASE (không AI_MOCK) với khóa trong .env.local.
# Dùng: bash scripts/ai-bench/run.sh <gemini|openrouter> [model] [baseUrl]
# Script không đọc khóa; chỉ sửa app_config/chapters/chapter_translations trong DB local.
set -euo pipefail
provider="${1:?provider}"
model="${2:-}"
base="${3:-http://localhost:3200}"
dir="$(cd "$(dirname "$0")" && pwd)"
db=(docker exec -i supabase_db_nifinovel psql -U postgres -v ON_ERROR_STOP=1 -Atq)

# Chương đo: 90/91 = fixture dài (lặp 2 lần), 1 = seed ngắn để ước lượng phần prompt cố định.
"${db[@]}" -v en="$(cat "$dir/fixtures/en.txt")" -v zh="$(cat "$dir/fixtures/zh.txt")" -v p="[\"$provider\"]" <<'SQL'
insert into public.chapters (novel_id, number, title, content, moderation_status, published_at)
select n.id, x.num, x.title, x.body, 'approved', now()
from public.novels n
join (values ('p110-lantern', 90, 'The Door at Low Tide', :'en'), ('p110-lantern', 91, 'The Door at Low Tide (II)', :'en'),
             ('p110-bridge', 90, '还风的人', :'zh'), ('p110-bridge', 91, '还风的人（二）', :'zh')) as x(slug, num, title, body)
  on n.slug = x.slug
where not exists (select 1 from public.chapters c where c.novel_id = n.id and c.number = x.num);
delete from public.chapter_translations t using public.chapters c, public.novels n
where t.chapter_id = c.id and c.novel_id = n.id and n.slug in ('p110-lantern', 'p110-bridge') and c.number in (1, 90, 91);
update public.app_config set value = :'p'::jsonb where key = 'ai.providers.translate';
SQL
if [ -n "$model" ]; then
  "${db[@]}" -v k="ai.models.$provider" -v m="[\"$model\"]" <<'SQL'
update public.app_config set value = jsonb_set(value, '{translate}', :'m'::jsonb) where key = :'k';
SQL
fi

echo "# provider=$provider; chờ 65s để cache cấu hình AI (60s) của server hết hạn" >&2
sleep 65

measure() {  # $1 = nhãn, còn lại = slug:number
  local label="$1"; shift
  local since; since="$("${db[@]}" -c "select now()")"
  node "$dir/bench.mjs" "$base" "$@" | sed "s/^/{\"label\":\"$label\",\"bench\":/; s/$/}/"
  "${db[@]}" -v since="$since" -v label="$label" <<'SQL'
select json_build_object('label', :'label', 'usage', json_build_object(
  'calls', count(*), 'ok', count(*) filter (where status = 'ok'),
  'errors', count(*) filter (where status <> 'ok'),
  'models', string_agg(distinct provider || '/' || model, ','),
  'inputTokens', sum(input_tokens) filter (where status = 'ok'),
  'outputTokens', sum(output_tokens) filter (where status = 'ok'),
  'ttftP50', percentile_disc(0.5) within group (order by ttft_ms) filter (where status = 'ok'),
  'ttftP75', percentile_disc(0.75) within group (order by ttft_ms) filter (where status = 'ok'),
  'latencyP75', percentile_disc(0.75) within group (order by latency_ms) filter (where status = 'ok')))
from public.ai_usage where feature = 'translate' and created_at >= :'since'::timestamptz;
SQL
}

out() {  # độ dài nguồn/đích để tính ký tự/token (không in nội dung)
  "${db[@]}" -v slug="$1" -v num="$2" <<'SQL'
select json_build_object('chapter', :'slug' || ':' || :'num',
  'srcChars', char_length(c.content), 'srcTitleChars', char_length(c.title),
  'viChars', (select coalesce(sum(char_length(v)), 0) from jsonb_each_text(t.paragraphs) as p(k, v)),
  'viTitleChars', char_length(t.title), 'status', t.status, 'model', t.provider || '/' || t.model)
from public.chapters c join public.novels n on n.id = c.novel_id
left join public.chapter_translations t on t.chapter_id = c.id
where n.slug = :'slug' and c.number = :'num'::int;
SQL
}

# SHORT=0 bỏ chương ngắn; ROUNDS="1 2" chọn vòng; GAP giây nghỉ giữa các chương (tránh rpm của bộ giới hạn nội bộ).
if [ "${SHORT:-1}" = 1 ]; then
  measure "$provider-en-short" p110-lantern:1
  measure "$provider-zh-short" p110-bridge:1
fi
for r in ${ROUNDS:-1 2}; do
  sleep "${GAP:-61}"; measure "$provider-en-r$r" "p110-lantern:$((89 + r))"
  sleep "${GAP:-61}"; measure "$provider-zh-r$r" "p110-bridge:$((89 + r))"
done
for t in "p110-lantern 1" "p110-bridge 1" "p110-lantern 90" "p110-bridge 90" "p110-lantern 91" "p110-bridge 91"; do out $t; done
