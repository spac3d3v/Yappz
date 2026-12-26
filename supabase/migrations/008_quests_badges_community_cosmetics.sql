create table public.user_badges (
  user_id uuid not null references public.profiles(id) on delete cascade,
  badge text not null,
  earned_at timestamptz not null default now(),
  primary key (user_id, badge)
);
alter table public.user_badges enable row level security;
revoke all on public.user_badges from anon, authenticated;
grant select on public.user_badges to authenticated;
create policy badges_select on public.user_badges for select to authenticated using ((select private.mfa_ok()));

create table public.custom_cosmetics (
  id bigint generated always as identity primary key,
  owner uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('frame','badge','banner')),
  name text not null check (char_length(btrim(name)) between 1 and 30),
  path text not null unique check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|png|gif)$'),
  status text not null default 'pending' check (status in ('pending','approved')),
  created_at timestamptz not null default now()
);
create index custom_cosmetics_owner on public.custom_cosmetics (owner);
alter table public.custom_cosmetics enable row level security;
revoke all on public.custom_cosmetics from anon, authenticated;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select private.staff_rank(auth.uid()) >= 2 $$;
create function private.cosmetic_count() returns bigint
language sql stable security definer set search_path = '' as $$ select count(*) from public.custom_cosmetics where owner = auth.uid() $$;
create function private.cosmetic_file_count() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects where bucket_id = 'cosmetics' and (storage.foldername(name))[1] = auth.uid()::text $$;
revoke execute on function private.is_admin(), private.cosmetic_count(), private.cosmetic_file_count() from public, anon;
grant execute on function private.is_admin(), private.cosmetic_count(), private.cosmetic_file_count() to authenticated;

grant select, delete on public.custom_cosmetics to authenticated;
grant insert (owner, kind, name, path) on public.custom_cosmetics to authenticated;
grant update (status) on public.custom_cosmetics to authenticated;
create policy cosmetics_select on public.custom_cosmetics for select to authenticated
  using (status = 'approved' or owner = (select auth.uid()) or (select private.is_admin()));
create policy cosmetics_insert on public.custom_cosmetics for insert to authenticated
  with check (owner = (select auth.uid()) and split_part(path, '/', 1) = owner::text and private.can_post()
    and (private.cosmetic_count() < 5 or private.is_admin()));
create policy cosmetics_update on public.custom_cosmetics for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy cosmetics_delete on public.custom_cosmetics for delete to authenticated
  using (owner = (select auth.uid()) or (select private.is_admin()));
create policy require_mfa on public.custom_cosmetics as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cosmetics', 'cosmetics', true, 307200, array['image/webp','image/png','image/gif']);
create policy cosmetics_file_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'cosmetics' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok())
  and (private.cosmetic_file_count() < 10 or private.is_admin()));
create policy cosmetics_file_select on storage.objects for select to authenticated using (
  bucket_id = 'cosmetics' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin())));
create policy cosmetics_file_delete on storage.objects for delete to authenticated using (
  bucket_id = 'cosmetics' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin())) and (select private.mfa_ok()));

create function public.quests() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); p public.profiles; sent bigint; pics bigint; friends bigint; reacted bigint; made bigint; days bigint; result jsonb;
begin
  select * into p from public.profiles where id = me;
  select count(*), count(*) filter (where content like 'yappz-%') into sent, pics from public.messages where sender_id = me;
  select count(*) into friends from public.friendships where status = 'accepted' and me in (requester_id, addressee_id);
  select count(*) into reacted from public.messages m where me in (m.sender_id, m.recipient_id)
    and exists (select 1 from jsonb_each(m.reactions) r where r.value ? me::text);
  select count(*) into made from public.custom_cosmetics where owner = me and status = 'approved';
  select floor(extract(epoch from now() - p.created_at) / 86400) into days;

  with q(n, id, have, goal) as (values
    (1, 'first_message', sent, 1), (2, 'chatter', sent, 100), (3, 'first_friend', friends, 1), (4, 'squad', friends, 5),
    (5, 'reactor', reacted, 1), (6, 'show_and_tell', pics, 1),
    (7, 'all_about_me', (coalesce(p.avatar_path, '') <> '')::int + (coalesce(p.bio, '') <> '')::int, 2),
    (8, 'dressed_up', (coalesce(p.cosmetics ->> 'frame', '') <> '')::int, 1),
    (9, 'regular', days, 7), (10, 'creator', made, 1)),
  won as (
    insert into public.user_badges (user_id, badge) select me, q.id from q where q.have >= q.goal
    on conflict do nothing returning badge)
  select jsonb_agg(jsonb_build_object('id', q.id, 'have', least(q.have, q.goal), 'goal', q.goal,
      'earned', q.have >= q.goal or exists (select 1 from public.user_badges b where b.user_id = me and b.badge = q.id),
      'new', exists (select 1 from won w where w.badge = q.id)) order by q.n)
    into result from q;
  return result;
end $$;
revoke execute on function public.quests() from public, anon;
grant execute on function public.quests() to authenticated;
