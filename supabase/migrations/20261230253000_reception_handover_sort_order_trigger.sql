-- Fix found during live verification of the Keep-style redesign: computing
-- sort_order client-side from the already-loaded entries list is racy --
-- two quick-adds issued close together (well within the realtime
-- round-trip that updates each client's own copy of `entries`) can each
-- compute the same "next" value from a stale snapshot, landing a newly
-- added row at the SAME OR A LOWER sort_order than rows already in the
-- section. Move the computation server-side instead: every insert gets
-- max(sort_order)+1 for its own (property_id, department) scope,
-- regardless of whatever the client sends, so ordering is correct no
-- matter how fast two quick-adds land. Drag-reorder (an UPDATE, not an
-- INSERT) is untouched -- it already writes its own explicit positions.

begin;

create or replace function handover_entries_set_sort_order() returns trigger
language plpgsql as $$
begin
  select coalesce(max(sort_order), -1) + 1 into new.sort_order
  from handover_entries
  where property_id = new.property_id and department = new.department;
  return new;
end;
$$;

create trigger handover_entries_sort_order_before_insert
  before insert on handover_entries
  for each row execute function handover_entries_set_sort_order();

commit;
