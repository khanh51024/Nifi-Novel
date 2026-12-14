-- Giá trị mẫu. P3-06 đối chiếu model và hạn mức thật trước khi triển khai.
insert into public.app_config (key, value, is_public) values
  ('ai.providers.moderate', '["gemini", "openrouter"]', false),
  ('ai.providers.extract', '["gemini", "openrouter"]', false),
  ('ai.models.gemini', '{"translate":["gemini-2.5-flash"],"moderate":["gemini-2.5-flash-lite"],"extract":["gemini-2.5-flash-lite"]}', false),
  ('ai.models.openrouter', '{"translate":["meta-llama/llama-3.3-70b-instruct:free"],"moderate":["meta-llama/llama-3.3-70b-instruct:free"],"extract":["meta-llama/llama-3.3-70b-instruct:free"]}', false),
  ('ai.models.grok', '{"translate":[],"moderate":[],"extract":[]}', false),
  ('ai.timeouts', '{"firstTokenMs":8000,"chunkMs":30000}', false),
  ('ai.chars_per_token', '{"en":4,"zh":1.5,"vi":3}', false),
  ('ai.breaker_failures', '3', false)
on conflict (key) do nothing;

-- Mock không giữ chỗ của nhà cung cấp thật và có thể ghi telemetry trên Supabase local.
alter type public.ai_provider add value if not exists 'mock';

create function api.record_ai_usage(
  p_actor uuid, p_feature public.ai_feature, p_provider public.ai_provider, p_model text,
  p_input int, p_output int, p_cached int, p_latency_ms int, p_ttft_ms int, p_status public.ai_call_status
) returns void language plpgsql security definer set search_path = '' as
$$
begin
  if p_actor is not null then
    perform private.set_actor(p_actor);
    perform private.assert_active(p_actor);
  end if;
  if p_feature is null or p_provider is null or p_status is null or p_model is null
    or char_length(p_model) not between 1 and 100
    or p_input is null or p_output is null or p_cached is null or p_latency_ms is null
    or least(p_input, p_output, p_cached, p_latency_ms, p_ttft_ms) < 0 then
    perform private.raise('PT400', 'Thông số ghi nhận AI không hợp lệ');
  end if;
  perform private.enforce_rate_limit(
    'ai:usage:' || coalesce(p_actor::text, 'system:' || p_provider::text), 6000, 60
  );
  insert into public.ai_usage (
    user_id, feature, provider, model, input_tokens, output_tokens, cached_tokens, latency_ms, ttft_ms, status
  ) values (
    p_actor, p_feature, p_provider, p_model, p_input, p_output, p_cached, p_latency_ms, p_ttft_ms, p_status
  );
end;
$$;

revoke execute on function api.record_ai_usage(uuid, public.ai_feature, public.ai_provider, text, int, int, int, int, int, public.ai_call_status)
  from public, anon, authenticated;
grant execute on function api.record_ai_usage(uuid, public.ai_feature, public.ai_provider, text, int, int, int, int, int, public.ai_call_status)
  to service_role;
