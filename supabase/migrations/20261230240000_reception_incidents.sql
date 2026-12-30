-- Reception R6: Incidents & Service Recovery.
--
-- Property_id-native, gated on reception.view/reception.manage -- same
-- shape as handover_entries/room_exceptions. status carries the brief's
-- own 7-stage workflow literally (registrato -> classificato -> assegnato
-- -> in_carico -> risolto -> verificato -> chiuso) as an ordered check
-- constraint; the frontend advances one stage at a time rather than
-- jumping, so the history of what actually happened stays honest.
--
-- room_number/stay_id are loose references, same precedent as
-- handover_entries/room_exceptions/housekeeping_maintenance_tickets.

begin;

create table incidents (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 160),
  description text,
  category text not null default 'altro' check (category in ('camera', 'servizio', 'struttura', 'ospite', 'altro')),
  severity text not null default 'media' check (severity in ('bassa', 'media', 'alta', 'critica')),
  department text not null default 'reception' check (department in ('reception', 'housekeeping', 'maintenance', 'porter')),
  room_number text,
  stay_id uuid,
  status text not null default 'registrato' check (status in ('registrato', 'classificato', 'assegnato', 'in_carico', 'risolto', 'verificato', 'chiuso')),
  reported_by uuid references profiles(id) on delete set null,
  resolution_note text,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index incidents_property_idx on incidents(property_id, status, created_at desc);

create trigger incidents_set_updated_at before update on incidents
  for each row execute function set_updated_at();

alter table incidents enable row level security;

create policy incidents_select on incidents for select to authenticated
  using (has_permission(property_id, 'reception.view'));

create policy incidents_insert on incidents for insert to authenticated
  with check (has_permission(property_id, 'reception.manage'));

create policy incidents_update on incidents for update to authenticated
  using (has_permission(property_id, 'reception.manage'))
  with check (has_permission(property_id, 'reception.manage'));

create policy incidents_delete on incidents for delete to authenticated
  using (has_permission(property_id, 'reception.manage'));

grant select, insert on incidents to authenticated;
grant update (category, severity, department, status, resolution_note, closed_at) on incidents to authenticated;
grant delete on incidents to authenticated;

comment on table incidents is
  'Reception''s Segnalazioni: registrazione -> classificazione -> assegnazione -> presa in carico -> risoluzione -> verifica -> chiusura. room_number/stay_id are loose, unenforced references to other modules'' own records.';

commit;
