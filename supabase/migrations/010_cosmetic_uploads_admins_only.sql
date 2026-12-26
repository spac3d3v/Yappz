drop policy cosmetics_insert on public.custom_cosmetics;
create policy cosmetics_insert on public.custom_cosmetics for insert to authenticated
  with check (owner = (select auth.uid()) and split_part(path, '/', 1) = owner::text and private.can_post() and private.is_admin());
drop policy cosmetics_file_insert on storage.objects;
create policy cosmetics_file_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'cosmetics' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok()) and (select private.is_admin()));
