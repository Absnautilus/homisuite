-- "body" always carries a plain-Italian rendering (readable from
-- app.homisuite, which has no per-locale i18n of its own, and the only
-- sensible fallback for free text); "phrase_code" is set only for the
-- small set of canned phrases apps/staff knows how to re-render in the
-- viewer's OWN locale (room_ready / running_late / guest_needs_assistance)
-- -- a free-text message has none, and app.homisuite never needs one.
alter table housekeeping_messages add column if not exists phrase_code text;
