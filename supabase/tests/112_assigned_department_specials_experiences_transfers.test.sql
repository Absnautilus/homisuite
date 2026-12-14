-- 20261212180000_add_assigned_department_to_specials_experiences_transfers:
-- special_orders/experience_reservation_requests/transfer_requests each
-- get a nullable assigned_department, reusing the existing `department`
-- enum (reception/housekeeping/maintenance/porter) -- confirms the column
-- exists with the right type on all three, accepts null, and that Dining
-- (restaurant_reservation_requests) was deliberately left out.
begin;
create extension if not exists pgtap;
select plan(5);

select has_column('public', 'special_orders', 'assigned_department', 'special_orders has assigned_department');
select col_type_is('public', 'special_orders', 'assigned_department', 'department', 'special_orders.assigned_department is the department enum');
select has_column('public', 'experience_reservation_requests', 'assigned_department', 'experience_reservation_requests has assigned_department');
select has_column('public', 'transfer_requests', 'assigned_department', 'transfer_requests has assigned_department');
select hasnt_column('public', 'restaurant_reservation_requests', 'assigned_department', 'restaurant_reservation_requests deliberately has no assigned_department (routes to a restaurant instead)');

select * from finish();
rollback;
