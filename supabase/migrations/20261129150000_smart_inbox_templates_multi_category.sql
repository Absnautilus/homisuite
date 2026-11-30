-- smart_inbox_templates.category was a single value, but the "quando usarlo"
-- moment a template applies to is often more than one stage of the stay
-- (e.g. a check-in-time template that's also useful mid-stay for a late
-- arrival) -- widened to a non-empty array so staff can pick every moment it
-- applies to, same array-with-CHECK shape already used for
-- smart_inbox_settings.enabled_sources. Purely a staff-side organizational
-- field: ai.ts's buildKnowledgeBlock() reads only when_to_use, never this
-- column, so the AI pipeline is unaffected.
begin;

alter table smart_inbox_templates add column categories text[];

update smart_inbox_templates set categories = array[category];

alter table smart_inbox_templates
  alter column categories set not null,
  alter column categories set default array['altro'],
  add constraint smart_inbox_templates_categories_check
    check (
      categories <@ array['prima_arrivo', 'prenotazioni', 'soggiorno', 'dopo', 'altro']
      and cardinality(categories) > 0
    );

alter table smart_inbox_templates drop column category;

commit;
