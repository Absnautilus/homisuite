-- Per the user's own explicit request, comparing Specials'/Experiences'
-- bare "Modifica categoria" modal against Ristoranti's own (which has a
-- photo picker): give both modules the identical photo idiom Dining's
-- categories already use (20261117120000_dining_category_photos), extended
-- to the item level too (specials/experiences themselves), which Dining
-- itself never had a manual-upload equivalent for (its own item-level
-- image_url columns are Google-Places-sourced, not staff-uploaded -- see
-- 20261114221500/20261114230000) -- so the item-level bucket pair here is
-- a new pattern, not a port, even though it reuses the exact same shape.
--
-- Four buckets, not one shared bucket: matches the one-bucket-per-purpose
-- convention `dining-category-photos`/`property-logos` already established,
-- rather than inventing a shared-bucket-with-subpath scheme this codebase
-- doesn't otherwise use. Object path is `<hotel_id>/<entity_id>` in every
-- case, exactly like dining-category-photos.
begin;

alter table special_categories add column image_url text;
alter table specials add column image_url text;
alter table experience_categories add column image_url text;
alter table experiences add column image_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('specials-category-photos', 'specials-category-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp']),
  ('specials-item-photos', 'specials-item-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp']),
  ('experiences-category-photos', 'experiences-category-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp']),
  ('experiences-item-photos', 'experiences-item-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- One extractor per module (not per bucket): the path shape is identical
-- across a module's own category/item buckets, same as
-- storage_extract_dining_hotel_id already is for dining's one bucket.
create function storage_extract_specials_hotel_id(path text) returns uuid
language sql stable set search_path = public as $$
  select case
    when (storage.foldername(path))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then ((storage.foldername(path))[1])::uuid
    else null
  end;
$$;

create function storage_extract_experiences_hotel_id(path text) returns uuid
language sql stable set search_path = public as $$
  select case
    when (storage.foldername(path))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then ((storage.foldername(path))[1])::uuid
    else null
  end;
$$;

grant execute on function storage_extract_specials_hotel_id(text) to authenticated;
grant execute on function storage_extract_experiences_hotel_id(text) to authenticated;

create policy specials_photos_select on storage.objects for select to authenticated
  using (bucket_id in ('specials-category-photos', 'specials-item-photos') and has_property_access(legacy_hotel_property_id(storage_extract_specials_hotel_id(name))));
create policy specials_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('specials-category-photos', 'specials-item-photos') and has_permission(legacy_hotel_property_id(storage_extract_specials_hotel_id(name)), 'specials.manage'));
create policy specials_photos_update on storage.objects for update to authenticated
  using (bucket_id in ('specials-category-photos', 'specials-item-photos') and has_permission(legacy_hotel_property_id(storage_extract_specials_hotel_id(name)), 'specials.manage'))
  with check (bucket_id in ('specials-category-photos', 'specials-item-photos') and has_permission(legacy_hotel_property_id(storage_extract_specials_hotel_id(name)), 'specials.manage'));
create policy specials_photos_delete on storage.objects for delete to authenticated
  using (bucket_id in ('specials-category-photos', 'specials-item-photos') and has_permission(legacy_hotel_property_id(storage_extract_specials_hotel_id(name)), 'specials.manage'));

create policy experiences_photos_select on storage.objects for select to authenticated
  using (bucket_id in ('experiences-category-photos', 'experiences-item-photos') and has_property_access(legacy_hotel_property_id(storage_extract_experiences_hotel_id(name))));
create policy experiences_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('experiences-category-photos', 'experiences-item-photos') and has_permission(legacy_hotel_property_id(storage_extract_experiences_hotel_id(name)), 'experiences.manage'));
create policy experiences_photos_update on storage.objects for update to authenticated
  using (bucket_id in ('experiences-category-photos', 'experiences-item-photos') and has_permission(legacy_hotel_property_id(storage_extract_experiences_hotel_id(name)), 'experiences.manage'))
  with check (bucket_id in ('experiences-category-photos', 'experiences-item-photos') and has_permission(legacy_hotel_property_id(storage_extract_experiences_hotel_id(name)), 'experiences.manage'));
create policy experiences_photos_delete on storage.objects for delete to authenticated
  using (bucket_id in ('experiences-category-photos', 'experiences-item-photos') and has_permission(legacy_hotel_property_id(storage_extract_experiences_hotel_id(name)), 'experiences.manage'));

commit;
