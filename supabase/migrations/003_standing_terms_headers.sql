create table public.account_standing (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  warnings int not null default 0 check (warnings >= 0),
  pledged_level int not null default 0,
  last_reason text not null default '',
  banned_until timestamptz,
  terms_version text not null default ''
);
alter table public.account_standing enable row level security;
revoke all on public.account_standing from anon, authenticated;
grant select on public.account_standing to authenticated;
create policy standing_select on public.account_standing for select to authenticated using (user_id = (select auth.uid()));

create table public.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid references public.profiles(id) on delete set null,
  target_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;

create function private.can_post() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.account_standing s where s.user_id = auth.uid()
    and s.terms_version <> ''
    and (s.banned_until is null or s.banned_until < now())
    and (s.warnings < 2 or s.pledged_level >= s.warnings))
$$;

create function private.require_good_standing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not private.can_post() then
    raise exception 'Your account can''t do that right now. Check Settings, then Standing.';
  end if;
  return new;
end $$;
create trigger standing_messages before insert on public.messages for each row execute function private.require_good_standing();
create trigger standing_friendships before insert on public.friendships for each row execute function private.require_good_standing();
create trigger standing_profiles before update on public.profiles for each row execute function private.require_good_standing();
revoke execute on function private.can_post(), private.require_good_standing() from public, anon;
grant execute on function private.can_post() to authenticated;
create policy uploads_standing on storage.objects as restrictive for insert to authenticated with check (private.can_post());

create function public.accept_terms(version text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  insert into public.account_standing (user_id, terms_version) values (me, left(version, 20))
  on conflict (user_id) do update set terms_version = excluded.terms_version;
end $$;

create function public.take_pledge() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  update public.account_standing set pledged_level = warnings where user_id = me;
end $$;

create function public.report_user(other_id uuid, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if other_id = me or (select count(*) from public.reports where reporter_id = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'You can''t send that report right now.';
  end if;
  insert into public.reports (reporter_id, target_id, reason) values (me, other_id, btrim(why));
end $$;

-- Owner only: run these from the Supabase SQL editor.
create function public.warn_user(name text, why text) returns int
language sql security definer set search_path = '' as $$
  insert into public.account_standing (user_id, warnings, last_reason)
  select id, 1, why from public.profiles where username = lower(name)
  on conflict (user_id) do update set warnings = public.account_standing.warnings + 1, last_reason = excluded.last_reason
  returning warnings
$$;
create function public.ban_user(name text, days int) returns void
language sql security definer set search_path = '' as $$
  insert into public.account_standing (user_id, banned_until)
  select id, now() + make_interval(days => days) from public.profiles where username = lower(name)
  on conflict (user_id) do update set banned_until = excluded.banned_until
$$;
create function public.clear_warnings(name text) returns void
language sql security definer set search_path = '' as $$
  update public.account_standing set warnings = 0, pledged_level = 0, last_reason = '', banned_until = null
  where user_id = (select id from public.profiles where username = lower(name))
$$;
revoke execute on function public.accept_terms(text), public.take_pledge(), public.report_user(uuid, text),
  public.warn_user(text, text), public.ban_user(text, int), public.clear_warnings(text) from public, anon, authenticated;
grant execute on function public.accept_terms(text), public.take_pledge(), public.report_user(uuid, text) to authenticated;

-- profile headers live in the same bucket as avatars
alter table public.profiles add column header_path text
  check (header_path is null or (split_part(header_path, '/', 1) = id::text and char_length(header_path) <= 200));
grant update (header_path) on public.profiles to authenticated;
drop policy avatars_cap on storage.objects;
create policy avatars_cap on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'avatars' or private.avatar_count() < 5);
