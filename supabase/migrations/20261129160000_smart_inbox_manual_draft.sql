-- Manual draft creation, for when the assistant has no bozza for a message
-- (AI unavailable/refused/budget_exceeded today never creates a draft row
-- at all -- see pipeline.ts's finish(..., {status: 'needs_attention'})
-- paths) and staff want to answer by picking a template instead of waiting
-- on or retrying the AI. smart_inbox_drafts has no insert grant for
-- `authenticated` at all -- every draft is written by the Edge Function
-- with the service role -- so this is a narrow, permission-checked RPC for
-- the one new case: a message with no draft yet. It writes the same
-- unique(message_id) row the AI pipeline itself writes to (saveDraft in
-- pipeline.ts), so a later "Rigenera bozza" still works exactly as today
-- (it overwrites whatever draft is there, same as it already does to an AI
-- draft a person has edited).
begin;

create function smart_inbox_create_manual_draft(p_message_id uuid, p_body text, p_template_title text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_property_id uuid;
  v_draft_id uuid;
begin
  select property_id into v_property_id from public.smart_inbox_messages where id = p_message_id;
  if v_property_id is null or not public.has_permission(v_property_id, 'smart_inbox.view') then
    raise exception 'not found or not permitted' using errcode = '42501';
  end if;
  if length(trim(p_body)) = 0 then
    raise exception 'the reply cannot be empty' using errcode = '22023';
  end if;
  if exists (select 1 from public.smart_inbox_drafts where message_id = p_message_id) then
    raise exception 'this message already has a draft' using errcode = '23505';
  end if;

  insert into public.smart_inbox_drafts (
    property_id, message_id, body, ai_body, model, status, edited_by, templates_used
  ) values (
    v_property_id, p_message_id, p_body, p_body, null, 'pending', auth.uid(),
    case when p_template_title is null then '{}'::text[] else array[p_template_title] end
  ) returning id into v_draft_id;

  update public.smart_inbox_messages set status = 'draft_ready', error = null where id = p_message_id;

  return v_draft_id;
end;
$$;

revoke all on function smart_inbox_create_manual_draft(uuid, text, text) from public, anon;
grant execute on function smart_inbox_create_manual_draft(uuid, text, text) to authenticated;

commit;
