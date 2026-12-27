create table public.spaces (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('group', 'server')),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  invite text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  created_at timestamptz not null default now()
);
create table public.space_members (
  space_id bigint not null references public.spaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create table public.channels (
  id bigint generated always as identity primary key,
  space_id bigint not null references public.spaces(id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9-]{1,24}$'),
  unique (space_id, name)
);
create table public.posts (
  id bigint generated always as identity primary key,
  channel_id bigint not null references public.channels(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (btrim(content) <> '' and char_length(content) <= case when content like 'g1:%' then 16000 else 2000 end),
  created_at timestamptz not null default now()
);
create table public.stories (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 200),
  path text check (path is null or (split_part(path, '/', 1) = user_id::text and char_length(path) <= 200)),
  created_at timestamptz not null default now(),
  check (btrim(body) <> '' or path is not null)
);
create index spaces_owner on public.spaces (owner_id);
create index space_members_user on public.space_members (user_id);
create index posts_channel on public.posts (channel_id, id desc);
create index posts_sender on public.posts (sender_id, created_at);
create index stories_user on public.stories (user_id, created_at);

create function private.is_member(space bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.space_members m where m.space_id = space and m.user_id = auth.uid()) $$;
create function private.in_channel(channel bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.channels c join public.space_members m on m.space_id = c.space_id
    where c.id = channel and m.user_id = auth.uid()) $$;
create function private.share_group(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.space_members x
    join public.space_members y on y.space_id = x.space_id
    join public.spaces s on s.id = x.space_id and s.kind = 'group'
    where x.user_id = a and y.user_id = b) $$;
create function private.posts_recent() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from public.posts where sender_id = auth.uid() and created_at > now() - interval '10 seconds' $$;
create function private.stories_today() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from public.stories where user_id = auth.uid() and created_at > now() - interval '1 day' $$;

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.channels enable row level security;
alter table public.posts enable row level security;
alter table public.stories enable row level security;
revoke all on public.spaces, public.space_members, public.channels, public.posts, public.stories from anon, authenticated;

grant select on public.spaces, public.space_members, public.channels to authenticated;
grant select, delete on public.posts, public.stories to authenticated;
grant insert (channel_id, sender_id, content) on public.posts to authenticated;
grant insert (user_id, body, path) on public.stories to authenticated;

create policy spaces_select on public.spaces for select to authenticated using (private.is_member(id) and private.mfa_ok());
create policy members_select on public.space_members for select to authenticated using (private.is_member(space_id) and private.mfa_ok());
create policy channels_select on public.channels for select to authenticated using (private.is_member(space_id) and private.mfa_ok());
create policy posts_select on public.posts for select to authenticated using (private.in_channel(channel_id) and private.mfa_ok());
create policy posts_insert on public.posts for insert to authenticated with check (
  sender_id = (select auth.uid()) and private.in_channel(channel_id) and private.can_post() and private.mfa_ok() and private.posts_recent() < 15);
create policy posts_delete on public.posts for delete to authenticated using (sender_id = (select auth.uid()) and private.mfa_ok());
create policy stories_select on public.stories for select to authenticated using (
  private.mfa_ok() and (user_id = (select auth.uid()) or (created_at > now() - interval '1 day' and private.are_friends(user_id, (select auth.uid())))));
create policy stories_insert on public.stories for insert to authenticated with check (
  user_id = (select auth.uid()) and private.can_post() and private.mfa_ok() and private.stories_today() < 5);
create policy stories_delete on public.stories for delete to authenticated using (user_id = (select auth.uid()) and private.mfa_ok());

create function public.create_space(kind text, name text, members uuid[] default '{}') returns bigint
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare me uuid := private.require_user(); made bigint; other uuid;
begin
  if not private.can_post() then raise exception 'You can''t do that right now.'; end if;
  if (select count(*) from public.spaces s where s.owner_id = me) >= 10 then raise exception 'You can own up to 10 groups and servers.'; end if;
  if cardinality(members) > 9 then raise exception 'Pick up to 9 friends.'; end if;
  insert into public.spaces (kind, name, owner_id) values (kind, btrim(name), me) returning id into made;
  insert into public.space_members (space_id, user_id) values (made, me);
  foreach other in array members loop
    if private.are_friends(me, other) then
      insert into public.space_members (space_id, user_id) values (made, other) on conflict do nothing;
    end if;
  end loop;
  insert into public.channels (space_id, name) values (made, 'general');
  return made;
end $$;

create function public.join_space(code text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); s public.spaces;
begin
  if not private.can_post() then raise exception 'You can''t do that right now.'; end if;
  select * into s from public.spaces x where x.invite = upper(btrim(join_space.code)) and x.kind = 'server';
  if s.id is null then raise exception 'That invite code isn''t valid.'; end if;
  perform pg_advisory_xact_lock(s.id);
  if (select count(*) from public.space_members m where m.space_id = s.id) >= 100 then raise exception 'That server is full.'; end if;
  insert into public.space_members (space_id, user_id) values (s.id, me) on conflict do nothing;
  return s.id;
end $$;

create function public.add_member(space bigint, friend uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); s public.spaces;
begin
  select * into s from public.spaces x where x.id = space;
  if s.id is null or not private.is_member(space) or not private.are_friends(me, friend) then raise exception 'You can''t add them.'; end if;
  perform pg_advisory_xact_lock(space);
  if (select count(*) from public.space_members m where m.space_id = space) >= (case when s.kind = 'group' then 10 else 100 end) then
    raise exception 'It''s full.';
  end if;
  insert into public.space_members (space_id, user_id) values (space, friend) on conflict do nothing;
end $$;

create function public.leave_space(space bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); next_owner uuid;
begin
  delete from public.space_members m where m.space_id = space and m.user_id = me;
  if not found then return; end if;
  select m.user_id into next_owner from public.space_members m where m.space_id = space order by m.joined_at limit 1;
  if next_owner is null then
    delete from public.spaces s where s.id = space;
  else
    update public.spaces s set owner_id = next_owner where s.id = space and s.owner_id = me;
  end if;
end $$;

create function public.create_channel(space bigint, name text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if not exists (select 1 from public.spaces s where s.id = space and s.owner_id = me and s.kind = 'server') then
    raise exception 'Only the server owner can add channels.';
  end if;
  if (select count(*) from public.channels c where c.space_id = space) >= 12 then raise exception 'A server can have 12 channels.'; end if;
  insert into public.channels (space_id, name) values (space, lower(btrim(create_channel.name)));
end $$;

create function public.my_spaces() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'kind', s.kind, 'name', s.name, 'owner_id', s.owner_id,
      'invite', case when s.kind = 'server' then s.invite end,
      'channels', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.id) from public.channels c where c.space_id = s.id),
      'members', (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
          'avatar_path', p.avatar_path, 'public_key', p.public_key) order by p.display_name)
        from public.space_members x join public.profiles p on p.id = x.user_id where x.space_id = s.id)
    ) order by s.id)
    from public.spaces s join public.space_members m on m.space_id = s.id and m.user_id = me), '[]'::jsonb);
end $$;

revoke execute on function private.is_member(bigint), private.in_channel(bigint), private.share_group(uuid, uuid), private.posts_recent(), private.stories_today() from public, anon;
grant execute on function private.is_member(bigint), private.in_channel(bigint), private.share_group(uuid, uuid), private.posts_recent(), private.stories_today() to authenticated;
revoke execute on function public.create_space(text, text, uuid[]), public.join_space(text), public.add_member(bigint, uuid), public.leave_space(bigint), public.create_channel(bigint, text), public.my_spaces() from public, anon;
grant execute on function public.create_space(text, text, uuid[]), public.join_space(text), public.add_member(bigint, uuid), public.leave_space(bigint), public.create_channel(bigint, text), public.my_spaces() to authenticated;

alter table public.signals drop constraint signals_kind_check;
alter table public.signals add constraint signals_kind_check check (kind in ('offer', 'answer', 'ice', 'end', 'ring', 'join', 'state'));
drop policy signals_insert on public.signals;
create policy signals_insert on public.signals for insert to authenticated with check (
  sender_id = (select auth.uid()) and (private.are_friends(sender_id, recipient_id) or private.share_group(sender_id, recipient_id))
  and private.can_post() and private.mfa_ok());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stories', 'stories', false, 1048576, array['image/webp', 'image/jpeg', 'image/png']);
create function private.story_file_count() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects where bucket_id = 'stories' and (storage.foldername(name))[1] = auth.uid()::text $$;
revoke execute on function private.story_file_count() from public, anon;
grant execute on function private.story_file_count() to authenticated;
create policy stories_file_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok()) and private.story_file_count() < 6);
create policy stories_file_select on storage.objects for select to authenticated using (
  bucket_id = 'stories' and (select private.mfa_ok()) and ((storage.foldername(name))[1] = (select auth.uid())::text
  or exists (select 1 from public.stories s where s.path = objects.name and s.created_at > now() - interval '1 day' and private.are_friends(s.user_id, (select auth.uid())))));
create policy stories_file_delete on storage.objects for delete to authenticated using (
  bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok()));

alter publication supabase_realtime add table public.posts, public.space_members;
