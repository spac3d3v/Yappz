create table public.user_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner','admin','mod'))
);
alter table public.user_roles enable row level security;
revoke all on public.user_roles from anon, authenticated;
grant select on public.user_roles to authenticated;
create policy roles_select on public.user_roles for select to authenticated using (private.can_see(user_id) and private.mfa_ok());
insert into public.user_roles select id, 'owner' from public.profiles where username = 'space';

create table public.mod_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  target_id uuid references public.profiles(id) on delete set null,
  action text not null, detail text not null default '', at timestamptz not null default now()
);
alter table public.mod_log enable row level security;
revoke all on public.mod_log from anon, authenticated;

alter table public.account_standing add column kicked_at timestamptz;

-- a kicked user's existing tokens stop working at once
create or replace function private.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select (coalesce(auth.jwt()->>'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'))
    and not exists (select 1 from public.account_standing s where s.user_id = auth.uid()
      and s.kicked_at > to_timestamp(coalesce((auth.jwt()->>'iat')::bigint, 0)))
$$;

create function private.staff_rank(u uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select case role when 'owner' then 3 when 'admin' then 2 else 1 end from public.user_roles where user_id = u), 0)
$$;

create function public.admin_users(q text default '') returns table (
  id uuid, username text, display_name text, email text, created_at timestamptz, last_seen timestamptz,
  warnings int, banned_until timestamptz, role text)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user(); r int := private.staff_rank(me);
begin
  if r < 1 then raise exception 'Staff only.'; end if;
  return query select p.id, p.username, p.display_name,
    case when r >= 2 then u.email::text end, p.created_at, pr.last_seen,
    coalesce(s.warnings, 0), s.banned_until, ro.role
  from public.profiles p join auth.users u on u.id = p.id
  left join public.presence pr on pr.user_id = p.id
  left join public.account_standing s on s.user_id = p.id
  left join public.user_roles ro on ro.user_id = p.id
  where q = '' or strpos(p.username, lower(q)) > 0 or strpos(lower(p.display_name), lower(q)) > 0
  order by p.created_at desc limit 50;
end $$;

create function public.admin_reports() returns table (id bigint, reporter text, target text, reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if private.staff_rank(me) < 1 then raise exception 'Staff only.'; end if;
  return query select x.id, a.username, b.username, x.reason, x.created_at from public.reports x
    left join public.profiles a on a.id = x.reporter_id join public.profiles b on b.id = x.target_id
    order by x.id desc limit 50;
end $$;

create function public.admin_action(target uuid, action text, detail text default '', days int default 0) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); r int := private.staff_rank(me);
begin
  if r < 1 or target = me or private.staff_rank(target) >= r then raise exception 'You can''t do that to this account.'; end if;
  insert into public.account_standing (user_id) values (target) on conflict do nothing;
  if action = 'warn' and btrim(detail) <> '' then
    update public.account_standing set warnings = warnings + 1, last_reason = left(btrim(detail), 200) where user_id = target;
  elsif action = 'ban' and days between 1 and (case when r >= 2 then 3650 else 30 end) then
    update public.account_standing set banned_until = now() + make_interval(days => days), last_reason = left(btrim(detail), 200) where user_id = target;
  elsif action = 'unban' then
    update public.account_standing set banned_until = null where user_id = target;
  elsif action = 'clear' and r >= 2 then
    update public.account_standing set warnings = 0, pledged_level = 0, last_reason = '', banned_until = null where user_id = target;
  elsif action = 'kick' and r >= 2 then
    update public.account_standing set kicked_at = now() where user_id = target;
    delete from auth.sessions where user_id = target;
  elsif action = 'role' and r = 3 and detail in ('admin','mod','none') then
    if detail = 'none' then delete from public.user_roles where user_id = target;
    else insert into public.user_roles values (target, detail) on conflict (user_id) do update set role = excluded.role; end if;
  else
    raise exception 'That action isn''t allowed.';
  end if;
  insert into public.mod_log (actor_id, target_id, action, detail) values (me, target, action, left(coalesce(detail, ''), 200) || case when days > 0 then ' (' || days || 'd)' else '' end);
end $$;

revoke execute on function private.staff_rank(uuid), public.admin_users(text), public.admin_reports(), public.admin_action(uuid, text, text, int) from public, anon, authenticated;
grant execute on function public.admin_users(text), public.admin_reports(), public.admin_action(uuid, text, text, int) to authenticated;

-- images in chats: private, readable only by the two people
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat', 'chat', false, 2097152, array['image/png','image/jpeg','image/webp','image/gif']);
create function private.chat_file_count() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects where bucket_id = 'chat' and (storage.foldername(name))[1] = auth.uid()::text
$$;
revoke execute on function private.chat_file_count() from public, anon;
grant execute on function private.chat_file_count() to authenticated;
create policy chat_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'chat' and (storage.foldername(name))[1] = (select auth.uid())::text and private.chat_file_count() < 25
  and exists (select 1 from public.friendships f where f.status = 'accepted'
    and (select auth.uid()) in (f.requester_id, f.addressee_id)
    and (storage.foldername(objects.name))[2] in (f.requester_id::text, f.addressee_id::text)));
create policy chat_select on storage.objects for select to authenticated using (
  bucket_id = 'chat' and (select auth.uid())::text in ((storage.foldername(name))[1], (storage.foldername(name))[2]) and (select private.mfa_ok()));
create policy chat_delete on storage.objects for delete to authenticated using (
  bucket_id = 'chat' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok()));

-- call signalling (connection setup only; audio and video go directly between browsers)
create table public.signals (
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('offer','answer','ice','end')),
  payload jsonb not null default '{}' check (pg_column_size(payload) < 30000),
  created_at timestamptz not null default now()
);
create index signals_age on public.signals (created_at);
alter table public.signals enable row level security;
revoke all on public.signals from anon, authenticated;
grant select on public.signals to authenticated;
grant insert (sender_id, recipient_id, kind, payload) on public.signals to authenticated;
create policy signals_select on public.signals for select to authenticated using ((select auth.uid()) in (sender_id, recipient_id) and (select private.mfa_ok()));
create policy signals_insert on public.signals for insert to authenticated with check (
  sender_id = (select auth.uid()) and private.are_friends(sender_id, recipient_id) and private.can_post() and private.mfa_ok());
create function private.prune_signals() returns trigger language plpgsql security definer set search_path = '' as $$
begin delete from public.signals where created_at < now() - interval '2 minutes'; return null; end $$;
create trigger signals_prune after insert on public.signals for each statement execute function private.prune_signals();
alter publication supabase_realtime add table public.signals;;
