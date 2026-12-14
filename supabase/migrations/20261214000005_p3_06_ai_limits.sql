-- P3-06: thay giá trị mẫu của P3-01 bằng số đo thật ngày 2026-12-15 (xem docs/agent-plans/tasks/P3-06.md).
-- gemini-2.5-flash không còn cho khóa mới (404); llama-3.3-70b-instruct:free đã ngừng bản free (404).
-- Hạn mức Gemini = gói Free của project (AI Studio): 3.5/3.1-flash-lite 15 RPM, 250K TPM, 500 RPD mỗi model.
-- OpenRouter :free không nạp credit: 20 RPM, 50 RPD.
update public.app_config set value = v.value, updated_at = now()
from (values
  ('ai.models.gemini', '{"translate":["gemini-3.5-flash-lite"],"moderate":["gemini-3.1-flash-lite"],"extract":["gemini-3.1-flash-lite"]}'::jsonb),
  ('ai.models.openrouter', '{"translate":["google/gemma-4-31b-it:free"],"moderate":["google/gemma-4-31b-it:free"],"extract":["google/gemma-4-31b-it:free"]}'::jsonb),
  ('ai.limits.gemini', '{"rpm":15,"tpm":250000,"rpd":500}'::jsonb),
  ('ai.limits.openrouter', '{"rpm":20,"tpm":0,"rpd":50}'::jsonb),
  -- TTFT flash-lite đo được 0,5–10 s (p75 ≈ 5,3 s): 8 s cắt nhầm lượt chậm.
  ('ai.timeouts', '{"firstTokenMs":12000,"chunkMs":30000}'::jsonb),
  -- zh ≈ 1 ký tự/token (đo 0,9–1,05); vi đo 3,1–3,3 giữ 3 cho an toàn; en giữ 4.
  ('ai.chars_per_token', '{"en":4,"zh":1,"vi":3}'::jsonb)
) as v(key, value)
where public.app_config.key = v.key;
