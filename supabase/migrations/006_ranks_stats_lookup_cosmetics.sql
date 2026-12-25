alter table public.profiles add column cosmetics jsonb not null default '{}'
  check (jsonb_typeof(cosmetics) = 'object' and pg_column_size(cosmetics) <= 300);
grant update (cosmetics) on public.profiles to authenticated;

create table public.ranks (
  id bigint generated always as identity primary key,
  name text not null unique check (char_length(name) between 1 and 20),
  icon text not null check (char_length(icon) between 1 and 8),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$')
);
create table public.user_ranks (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  rank_id bigint not null references public.ranks(id) on delete cascade
);
alter table public.ranks enable row level security;
alter table public.user_ranks enable row level security;
revoke all on public.ranks, public.user_ranks from anon, authenticated;
grant select on public.ranks, public.user_ranks to authenticated;
create policy ranks_select on public.ranks for select to authenticated using ((select private.mfa_ok()));
create policy user_ranks_select on public.user_ranks for select to authenticated using (private.can_see(user_id) and private.mfa_ok());

create function public.admin_rank(action text, target uuid default null, rank bigint default null, name text default null, icon text default null, color text default null)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := private.require_user(); r int := private.staff_rank(me);
begin
  if admin_rank.action = 'create' and r = 3 then
    insert into public.ranks (name, icon, color) values (btrim(admin_rank.name), btrim(admin_rank.icon), admin_rank.color);
  elsif admin_rank.action = 'delete' and r = 3 then
    delete from public.ranks k where k.id = admin_rank.rank;
  elsif admin_rank.action = 'give' and r >= 2 and (admin_rank.target = me or private.staff_rank(admin_rank.target) < r) then
    if admin_rank.rank is null then delete from public.user_ranks u where u.user_id = admin_rank.target;
    else insert into public.user_ranks values (admin_rank.target, admin_rank.rank) on conflict (user_id) do update set rank_id = excluded.rank_id; end if;
  else
    raise exception 'You can''t do that.';
  end if;
end $$;

drop function public.admin_users(text);
create function public.admin_users(q text default '', page int default 0) returns table (
  id uuid, username text, display_name text, avatar_path text, email text, created_at timestamptz, last_seen timestamptz,
  warnings int, banned_until timestamptz, role text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user(); r int := private.staff_rank(me);
begin
  if r < 1 then raise exception 'Staff only.'; end if;
  return query select p.id, p.username, p.display_name, p.avatar_path,
    case when r >= 2 then u.email::text end, p.created_at, pr.last_seen,
    coalesce(s.warnings, 0), s.banned_until, ro.role, count(*) over ()
  from public.profiles p join auth.users u on u.id = p.id
  left join public.presence pr on pr.user_id = p.id
  left join public.account_standing s on s.user_id = p.id
  left join public.user_roles ro on ro.user_id = p.id
  where q = '' or strpos(p.username, lower(q)) > 0 or strpos(lower(p.display_name), lower(q)) > 0
  order by p.created_at desc limit 25 offset greatest(page, 0) * 25;
end $$;

create function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if private.staff_rank(me) < 1 then raise exception 'Staff only.'; end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'new_week', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'online', (select count(*) from public.presence where last_seen > now() - interval '75 seconds'),
    'active_day', (select count(*) from public.presence where last_seen > now() - interval '24 hours'),
    'messages', (select count(*) from public.messages),
    'friendships', (select count(*) from public.friendships where status = 'accepted'),
    'reports_week', (select count(*) from public.reports where created_at > now() - interval '7 days'),
    'banned', (select count(*) from public.account_standing where banned_until > now()),
    'storage_bytes', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects),
    'db_bytes', pg_database_size(current_database()),
    'days', (select jsonb_agg(jsonb_build_object('day', to_char(d, 'Dy'),
        'messages', (select count(*) from public.messages m where m.created_at >= d and m.created_at < d + interval '1 day'),
        'signups', (select count(*) from public.profiles p where p.created_at >= d and p.created_at < d + interval '1 day')) order by d)
      from generate_series(date_trunc('day', now()) - interval '6 days', date_trunc('day', now()), interval '1 day') d));
end $$;

-- look someone up by their exact username
create function public.view_profile(name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user(); p public.profiles;
begin
  select * into p from public.profiles where username = lower(btrim(name));
  if p.id is null or (private.staff_rank(me) = 0 and exists (select 1 from public.blocks b where b.blocker_id = p.id and b.blocked_id = me)) then
    return null;
  end if;
  return jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'pronouns', p.pronouns,
    'bio', p.bio, 'avatar_path', p.avatar_path, 'header_path', p.header_path, 'cosmetics', p.cosmetics, 'created_at', p.created_at,
    'role', (select role from public.user_roles where user_id = p.id),
    'rank', (select to_jsonb(k) from public.user_ranks u join public.ranks k on k.id = u.rank_id where u.user_id = p.id));
end $$;

revoke execute on function public.admin_rank(text, uuid, bigint, text, text, text), public.admin_users(text, int), public.admin_stats(), public.view_profile(text) from public, anon;
grant execute on function public.admin_rank(text, uuid, bigint, text, text, text), public.admin_users(text, int), public.admin_stats(), public.view_profile(text) to authenticated;
