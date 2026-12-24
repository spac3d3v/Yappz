create table private.signup_attempts (ip text not null, at timestamptz not null default now());
create index signup_attempts_at on private.signup_attempts (at);

-- 10 per address and 200 overall each hour
create function public.allow_signup(client_ip text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('yappz_signup'));
  delete from private.signup_attempts where at < now() - interval '1 hour';
  if (select count(*) from private.signup_attempts) >= 200
     or (select count(*) from private.signup_attempts where ip = client_ip) >= 10 then
    return false;
  end if;
  insert into private.signup_attempts (ip) values (client_ip);
  return true;
end $$;
revoke execute on function public.allow_signup(text) from public, anon, authenticated;
grant execute on function public.allow_signup(text), public.username_available(text) to service_role;

-- nobody can fill the storage: at most 3 avatar files each (the app keeps 1)
create function private.avatar_count() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects where bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
$$;
revoke execute on function private.avatar_count() from public, anon;
grant execute on function private.avatar_count() to authenticated;
create policy avatars_cap on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'avatars' or private.avatar_count() < 3);
