-- Run after partner-demo.sql in a disposable local sandbox.
\set ON_ERROR_STOP on
begin;
select id as operator from service_partners where name='Orbite Tours' \gset
select auth_user_id as actor from service_partner_users where service_partner_id=:'operator' \gset
select id as foreign_order from special_orders where status='requested' limit 1 \gset
select set_config('request.jwt.claims',jsonb_build_object('sub',:'actor','role','authenticated')::text,true);
select set_config('request.jwt.claim.sub',:'actor',true);
select set_config('test.order',:'foreign_order',true);
set local role authenticated;
do $$
begin
  assert (select count(*)=1 from partner_catalog() where module='experiences' and rate=12);
  assert (select count(*)=3 from partner_requests());
  assert (select total=70 from partner_requests() where amount=3);
  assert (select total=50 from partner_requests() where amount=2);
  assert not exists(select from restaurant_reservation_requests);
  assert not exists(select from special_orders);
  assert not exists(select from service_partner_terms);
  assert not has_function_privilege('anon','partner_requests()','execute');
  assert not has_function_privilege('anon','partner_decide(text,uuid,boolean,uuid,text)','execute');
  begin
    perform partner_decide('specials',current_setting('test.order')::uuid,true);
    raise exception 'unlinked order accessible';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update specials set partner_id=:'operator' where name='Bouquet di stagione';
update restaurants set partner_id=:'operator' where name='Osteria Luna';
set local role authenticated;
do $$
declare
  b record;
  accept boolean;
  undo uuid;
begin
  assert (select count(distinct module)=3 from partner_catalog());
  assert (select count(*)=6 from partner_requests());
  assert (select count(*)=3 from restaurant_reservation_requests);
  for b in select module,id,status from partner_requests() where status in ('pending','requested')
    union all select 'dining',id,confirmation_status from restaurant_reservation_requests where confirmation_status='new'
  loop
    foreach accept in array array[true,false] loop
      undo:=partner_decide(b.module,b.id,accept);
      assert undo is not null;
      assert not exists(select from partner_requests() where id=b.id and status=b.status);
      assert not exists(select from restaurant_reservation_requests where id=b.id and confirmation_status=b.status);
      perform partner_decide(b.module,b.id,accept,undo);
      assert exists(select from partner_requests() where id=b.id and status=b.status)
        or exists(select from restaurant_reservation_requests where id=b.id and confirmation_status=b.status);
    end loop;
  end loop;
end $$;
reset role;
update service_partner_users set active=false where auth_user_id=:'actor';
set local role authenticated;
do $$ begin
  assert not exists(select from partner_requests());
  assert not exists(select from partner_catalog());
end $$;
rollback;
