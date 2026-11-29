-- Smart Inbox — optional per-property monthly AI spending limit.
--
-- `smart_inbox_settings.monthly_ai_budget_usd`: null (default) means no
-- limit. `smart_inbox_ai_usage.estimated_cost_usd` is computed once, at the
-- time usage is recorded (supabase/functions/_shared/smart-inbox/pricing.ts),
-- so both the budget check (pipeline.ts) and the "Consumo di questo mese"
-- display (apps/web) read the same stored number instead of re-pricing rows.

alter table smart_inbox_settings
  add column monthly_ai_budget_usd numeric
    constraint smart_inbox_settings_monthly_ai_budget_usd_non_negative check (monthly_ai_budget_usd is null or monthly_ai_budget_usd >= 0);

alter table smart_inbox_ai_usage
  add column estimated_cost_usd numeric;

grant insert (monthly_ai_budget_usd) on table smart_inbox_settings to authenticated;
grant update (monthly_ai_budget_usd) on table smart_inbox_settings to authenticated;
