begin;
-- Retain explicit column grants (including stay_id and monthly_ai_budget_usd).
-- A table-wide grant bypasses those restrictions even when RLS filters rows.
revoke insert, update on public.staff_profiles, public.smart_inbox_settings from authenticated;
revoke insert, update, delete on public.smart_inbox_conversations from authenticated;
grant insert (hotel_id,auth_user_id,name,department,active,login_username),
      update (hotel_id,auth_user_id,name,department,active,login_username,on_duty)
  on public.staff_profiles to authenticated;
grant update (assigned_to,is_urgent,stay_month,notes,stay_id)
  on public.smart_inbox_conversations to authenticated;
grant insert (property_id,reply_signature,tone,auto_draft,ignored_senders,signature_template,
              allow_property_signature,show_translation,enabled_sources,monthly_ai_budget_usd),
      update (property_id,reply_signature,tone,auto_draft,ignored_senders,signature_template,
              allow_property_signature,show_translation,enabled_sources,monthly_ai_budget_usd)
  on public.smart_inbox_settings to authenticated;

revoke all on public.service_partner_terms, public.restaurant_reservation_alternatives,
  public.experience_reservation_requests, public.special_orders from anon;
revoke execute on function public.save_restaurant_management(
  uuid,text,text,smallint,smallint,text,text,text,text,text[],boolean,integer,text,text,text,
  boolean,text,text,text,text,text,text,numeric,text,text,date,text,text,uuid
) from public,anon;
grant execute on function public.save_restaurant_management(
  uuid,text,text,smallint,smallint,text,text,text,text,text[],boolean,integer,text,text,text,
  boolean,text,text,text,text,text,text,numeric,text,text,date,text,text,uuid
) to authenticated;

-- The property-aware version accepts the original pagination arguments.
drop function if exists public.platform_list_audit_log(integer,integer);
revoke execute on function public.platform_list_audit_log(integer,integer,uuid) from public,anon;
grant execute on function public.platform_list_audit_log(integer,integer,uuid) to authenticated;
commit;
