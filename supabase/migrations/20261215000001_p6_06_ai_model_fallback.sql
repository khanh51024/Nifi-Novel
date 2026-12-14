update public.app_config
set updated_at = now(), value = '{
  "translate": ["gemini-3.5-flash-lite", "gemma-4-31b-it", "gemini-3.1-flash-lite"],
  "moderate": ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
  "extract": ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]
}'::jsonb
where key = 'ai.models.gemini';
