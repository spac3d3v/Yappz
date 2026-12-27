drop policy roles_select on public.user_roles;
create policy roles_select on public.user_roles for select to authenticated using ((select private.mfa_ok()));

create or replace function public.admin_users(q text default '', page int default 0) returns table (
  id uuid, username text, display_name text, avatar_path text, email text, created_at timestamptz, last_seen timestamptz,
  warnings int, banned_until timestamptz, role text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user(); r int := private.staff_rank(me);
begin
  if r < 1 then raise exception 'Staff only.'; end if;
  return query select p.id, p.username, p.display_name, p.avatar_path,
    null::text, p.created_at, pr.last_seen,
    coalesce(s.warnings, 0), s.banned_until, ro.role, count(*) over ()
  from public.profiles p
  left join public.presence pr on pr.user_id = p.id
  left join public.account_standing s on s.user_id = p.id
  left join public.user_roles ro on ro.user_id = p.id
  where q = '' or strpos(p.username, lower(q)) > 0 or strpos(lower(p.display_name), lower(q)) > 0
  order by p.created_at desc limit 25 offset greatest(page, 0) * 25;
end $$;

create or replace function public.report_user(other_id uuid, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if other_id = me then raise exception 'You can''t report yourself.'; end if;
  perform pg_advisory_xact_lock(hashtext('report:' || me::text));
  if exists (select 1 from public.reports where reporter_id = me and target_id = other_id and created_at > now() - interval '1 day') then
    raise exception 'You already reported this person today.';
  end if;
  if (select count(*) from public.reports where reporter_id = me and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You have reached today''s report limit.';
  end if;
  insert into public.reports (reporter_id, target_id, reason) values (me, other_id, btrim(why));
end $$;

do $$ declare d text := pg_get_functiondef('public.owner_backup()'::regprocedure); begin
  d := replace(d, 'jsonb_agg(t order by t.id), ''[]'') from public.messages t)',
    'jsonb_agg(case when t.content like ''e2:%'' then to_jsonb(t) else to_jsonb(t) - ''content'' end order by t.id), ''[]'') from public.messages t)');
  if d not like '%- ''content''%' then raise exception 'backup not updated'; end if;
  execute d;
end $$;

alter table public.messages drop constraint messages_content_check;
alter table public.messages add constraint messages_content_check
  check (btrim(content) <> '' and char_length(content) <= case when content like 'e2:%' then 24000 else 4000 end);

do $$ declare d text := pg_get_functiondef('public.edit_message(bigint,text)'::regprocedure); begin
  d := replace(d, 'most int := 2000', 'most int := 4000');
  d := replace(d, 'most := 12000', 'most := 24000');
  if d not like '%24000%' then raise exception 'edit_message not updated'; end if;
  execute d;
end $$;

create table public.wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  yapygams int not null default 0,
  gems int not null default 0,
  minutes int not null default 0,
  last_tick timestamptz not null default now()
);
alter table public.wallets enable row level security;
revoke all on public.wallets from anon, authenticated;
grant select on public.wallets to authenticated;
create policy wallets_select on public.wallets for select to authenticated using (user_id = (select auth.uid()) and (select private.mfa_ok()));

create function public.earn() returns public.wallets
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); w public.wallets;
begin
  insert into public.wallets (user_id) values (me) on conflict do nothing;
  update public.wallets x set
    minutes = x.minutes + 1,
    yapygams = x.yapygams + 1,
    gems = x.gems + case when (x.minutes + 1) % 60 = 0 then 1 else 0 end,
    last_tick = now()
  where x.user_id = me and x.last_tick <= now() - interval '55 seconds';
  select * into w from public.wallets x where x.user_id = me;
  return w;
end $$;
revoke execute on function public.earn() from public, anon;
grant execute on function public.earn() to authenticated;

create index if not exists feedback_user on public.feedback (user_id);
create index if not exists mod_log_actor on public.mod_log (actor_id);
create index if not exists mod_log_target on public.mod_log (target_id);
create index if not exists reports_reporter on public.reports (reporter_id, created_at);
create index if not exists reports_target on public.reports (target_id);
create index if not exists signals_recipient on public.signals (recipient_id);
create index if not exists signals_sender on public.signals (sender_id);
create index if not exists user_ranks_rank on public.user_ranks (rank_id);
