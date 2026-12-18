-- Legacy signatures have no verified staff session. They retain member/owner permissions.
create or replace function api.propose_term(p_actor uuid, p_glossary uuid, p_source text, p_target text,
  p_type public.term_type, p_note text, p_replaces uuid default null)
returns uuid language sql security definer set search_path = '' as $$
  select (private.p3_propose_term(p_actor, p_glossary, p_source, p_target, p_type, p_note, p_replaces,
    '{}', 50, false, false)->>'id')::uuid
$$;

create or replace function api.decide_term(p_actor uuid, p_term uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.set_actor(p_actor);
  perform private.assert_active(p_actor);
  perform private.enforce_rate_limit('term-decision:' || p_actor, 200, 3600);
  perform private.p3_decide_term(p_actor, p_term, p_approve, null, false, false);
end $$;

create or replace function api.delete_term(p_actor uuid, p_term uuid)
returns void language sql security definer set search_path = '' as $$
  select private.p3_delete_term(p_actor, p_term, false, false)
$$;

create or replace function api.resolve_translation_feedback(p_actor uuid, p_feedback uuid, p_status public.feedback_status)
returns void language sql security definer set search_path = '' as $$
  select api.resolve_translation_feedback(p_actor, p_feedback, p_status, false)
$$;

create or replace function api.edit_translation_paragraph(p_actor uuid, p_translation uuid, p_index int, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform api.edit_translation_paragraph(p_actor, p_translation, p_index, p_text, false, false);
end $$;
