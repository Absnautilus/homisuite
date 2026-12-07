-- Per the user's explicit request: staff should be able to enter
-- translations for Dining/Specials/Experiences categories and items, the
-- same way Housekeeping's request_categories/request_types already can at
-- the schema level (20260827121600_guest_requests_manual_translations) --
-- jsonb maps keyed by locale code, read by the guest app's AutoText
-- component with a fallback to the base (Italian) column when a locale's
-- key is missing or the whole map is empty. That migration's own schema
-- shape is reused exactly: category tables get name_i18n only (mirroring
-- request_categories, which has no description to translate); item tables
-- get name_i18n AND description_i18n (mirroring request_types).
--
-- Unlike Housekeeping, this time the admin UI to actually fill these in
-- is being built alongside the schema (see TranslationsEditor in
-- apps/web/src/components) -- Housekeeping's own columns were never
-- paired with one, which is exactly the gap the user was pointing at.
-- Per explicit user instruction, Housekeeping itself is NOT touched here;
-- only Dining/Specials/Experiences get the new admin UI.
--
-- No RLS changes needed: these are plain columns on already-RLS'd tables,
-- gated by whatever policy already covers the rest of each row (the same
-- *.manage write policy, the same public-read policy for guest display).
begin;

alter table dining_categories add column name_i18n jsonb not null default '{}'::jsonb;
alter table restaurants add column name_i18n jsonb not null default '{}'::jsonb;
alter table restaurants add column description_i18n jsonb not null default '{}'::jsonb;

alter table special_categories add column name_i18n jsonb not null default '{}'::jsonb;
alter table specials add column name_i18n jsonb not null default '{}'::jsonb;
alter table specials add column description_i18n jsonb not null default '{}'::jsonb;

alter table experience_categories add column name_i18n jsonb not null default '{}'::jsonb;
alter table experiences add column name_i18n jsonb not null default '{}'::jsonb;
alter table experiences add column description_i18n jsonb not null default '{}'::jsonb;

commit;
