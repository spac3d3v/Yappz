create schema if not exists private;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_.]{2,32}$'),
  display_name text not null check (char_length(display_name) between 1 and 32),
  nickname text not null default '' check (char_length(nickname) <= 32),
  pronouns text not null default '' check (char_length(pronouns) <= 40),
  bio text not null default '' check (char_length(bio) <= 190),
  custom_status text not null default '' check (char_length(custom_status) <= 60),
  games text[] not null default '{}' check (cardinality(games) <= 12 and char_length(array_to_string(games, '')) <= 400),
  connections jsonb not null default '[]' check (jsonb_typeof(connections) = 'array' and pg_column_size(connections) <= 2000),
  avatar_path text check (avatar_path is null or (split_part(avatar_path, '/', 1) = id::text and char_length(avatar_path) <= 200)),
  created_at timestamptz not null default now()
);

create table public.user_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null default 'purple' check (theme in ('purple','blue','green','rose')),
  prefs jsonb not null default '{}' check (jsonb_typeof(prefs) = 'object' and pg_column_size(prefs) <= 2000),
  phone text not null default '' check (char_length(phone) <= 24),
  note text not null default '' check (char_length(note) <= 256)
);

-- Date of birth: no API access at all.
create table private.birthdates (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dob date not null
);

create table public.presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'online' check (status in ('online','idle','dnd','invisible')),
  last_seen timestamptz not null default now()
);

create table public.friendships (
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  message text not null default '' check (char_length(message) <= 120),
  created_at timestamptz not null default now(),
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);
create unique index friendships_pair on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_addressee on public.friendships (addressee_id);

create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked on public.blocks (blocked_id);

create table public.messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 2000 and btrim(content) <> ''),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index messages_pair on public.messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), id desc);
create index messages_unread on public.messages (recipient_id) where read_at is null;
create index messages_sender on public.messages (sender_id);

-- ---------- helpers (not exposed through the API) ----------
create function private.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;

create function private.can_see(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select target = auth.uid()
    or exists (select 1 from public.friendships f where (f.requester_id = auth.uid() and f.addressee_id = target) or (f.addressee_id = auth.uid() and f.requester_id = target))
    or exists (select 1 from public.blocks b where b.blocker_id = auth.uid() and b.blocked_id = target)
$$;

create function private.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendships f where f.status = 'accepted'
    and ((f.requester_id = a and f.addressee_id = b) or (f.requester_id = b and f.addressee_id = a)))
$$;

create function private.require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.mfa_ok() then
    raise exception 'Please log in again.';
  end if;
  return auth.uid();
end $$;

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.presence enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.messages enable row level security;

revoke all on public.profiles, public.user_settings, public.presence, public.friendships, public.blocks, public.messages from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (username, display_name, nickname, pronouns, bio, custom_status, games, connections, avatar_path) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to authenticated using (private.can_see(id));
create policy profiles_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select on public.user_settings, public.presence to authenticated;
grant update (theme, prefs, phone, note) on public.user_settings to authenticated;
grant update (status, last_seen) on public.presence to authenticated;
create policy settings_select on public.user_settings for select to authenticated using (user_id = (select auth.uid()));
create policy settings_update on public.user_settings for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy presence_select on public.presence for select to authenticated using (user_id = (select auth.uid()));
create policy presence_update on public.presence for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- friendships and blocks are changed only through the functions below
grant select on public.friendships, public.blocks to authenticated;
create policy friendships_select on public.friendships for select to authenticated using ((select auth.uid()) in (requester_id, addressee_id));
create policy blocks_select on public.blocks for select to authenticated using (blocker_id = (select auth.uid()));

grant select, delete on public.messages to authenticated;
grant insert (sender_id, recipient_id, content) on public.messages to authenticated;
create policy messages_select on public.messages for select to authenticated using ((select auth.uid()) in (sender_id, recipient_id));
create policy messages_insert on public.messages for insert to authenticated with check (sender_id = (select auth.uid()) and private.are_friends(sender_id, recipient_id));
create policy messages_delete on public.messages for delete to authenticated using (sender_id = (select auth.uid()));

do $$ declare t text; begin
  foreach t in array array['profiles','user_settings','presence','friendships','blocks','messages'] loop
    execute format('create policy require_mfa on public.%I as restrictive for all to authenticated using ((select private.mfa_ok())) with check ((select private.mfa_ok()))', t);
  end loop;
end $$;

-- ---------- sign-up ----------
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uname text := lower(btrim(coalesce(new.raw_user_meta_data->>'username', '')));
  born date := (new.raw_user_meta_data->>'dob')::date;
begin
  if born is null or born > (current_date - interval '13 years') then
    raise exception 'You must be at least 13 to sign up.';
  end if;
  insert into public.profiles (id, username, display_name) values (new.id, uname, uname);
  insert into public.user_settings (user_id) values (new.id);
  insert into public.presence (user_id) values (new.id);
  insert into private.birthdates (user_id, dob) values (new.id, born);
  -- don't keep the date of birth in the token metadata
  update auth.users set raw_user_meta_data = raw_user_meta_data - 'dob' where id = new.id;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

create function public.username_available(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select lower(btrim(name)) ~ '^[a-z0-9_.]{2,32}$'
     and not exists (select 1 from public.profiles where username = lower(btrim(name)))
$$;

-- used only by the username-login Edge Function
create function public.email_for_username(name text) returns text
language sql stable security definer set search_path = '' as $$
  select u.email::text from public.profiles p join auth.users u on u.id = p.id where p.username = lower(btrim(name))
$$;

-- ---------- friends ----------
create function public.send_friend_request(target_username text, note text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); them uuid; f public.friendships;
begin
  select id into them from public.profiles where username = lower(btrim(target_username));
  if them is null or exists (select 1 from public.blocks where blocker_id = them and blocked_id = me) then
    raise exception 'No one found with that username.';
  end if;
  if them = me then raise exception 'You can''t add yourself.'; end if;
  if exists (select 1 from public.blocks where blocker_id = me and blocked_id = them) then
    raise exception 'Unblock this user first.';
  end if;
  select * into f from public.friendships where (requester_id = me and addressee_id = them) or (requester_id = them and addressee_id = me);
  if found then
    if f.status = 'accepted' then raise exception 'You''re already friends.'; end if;
    if f.requester_id = me then raise exception 'Request already sent.'; end if;
    perform public.respond_friend_request(them, true);
    return 'accepted';
  end if;
  insert into public.friendships (requester_id, addressee_id, message) values (me, them, left(btrim(coalesce(note, '')), 120));
  return 'sent';
end $$;

create function public.respond_friend_request(other_id uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); note text;
begin
  if accept then
    update public.friendships set status = 'accepted'
      where requester_id = other_id and addressee_id = me and status = 'pending' returning message into note;
    if found and note <> '' then
      insert into public.messages (sender_id, recipient_id, content) values (other_id, me, note);
    end if;
  else
    delete from public.friendships where requester_id = other_id and addressee_id = me and status = 'pending';
  end if;
end $$;

-- removes a friend, or cancels a request you sent
create function public.remove_friend(other_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  delete from public.friendships where (requester_id = me and addressee_id = other_id) or (requester_id = other_id and addressee_id = me);
end $$;

create function public.block_user(target_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); them uuid;
begin
  select id into them from public.profiles where username = lower(btrim(target_username));
  if them is null then raise exception 'No one found with that username.'; end if;
  if them = me then raise exception 'You can''t block yourself.'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (me, them) on conflict do nothing;
  perform public.remove_friend(them);
end $$;

create function public.unblock_user(other_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  delete from public.blocks where blocker_id = me and blocked_id = other_id;
end $$;

create function public.mark_read(other_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  update public.messages set read_at = now() where recipient_id = me and sender_id = other_id and read_at is null;
end $$;

-- everything the sidebar and friend lists need, in one call
create function public.get_social() returns table (
  id uuid, relation text, username text, display_name text, pronouns text, bio text, custom_status text,
  games text[], connections jsonb, avatar_path text, created_at timestamptz,
  status text, request_message text, unread bigint, last_message_id bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := private.require_user();
begin
  return query
  with rel as (
    select case when f.requester_id = me then f.addressee_id else f.requester_id end as other,
           case when f.status = 'accepted' then 'friend' when f.requester_id = me then 'outgoing' else 'incoming' end as relation,
           f.message
      from public.friendships f where me in (f.requester_id, f.addressee_id)
    union all
    select b.blocked_id, 'blocked', '' from public.blocks b where b.blocker_id = me
  )
  select p.id, r.relation, p.username, p.display_name,
    case when r.relation = 'friend' then p.pronouns else '' end,
    case when r.relation = 'friend' then p.bio else '' end,
    case when r.relation = 'friend' then p.custom_status else '' end,
    case when r.relation = 'friend' then p.games else '{}'::text[] end,
    case when r.relation = 'friend' then p.connections else '[]'::jsonb end,
    p.avatar_path, p.created_at,
    case when r.relation = 'friend' and pr.status <> 'invisible' and pr.last_seen > now() - interval '75 seconds'
         then pr.status else 'offline' end,
    r.message,
    (select count(*) from public.messages m where m.recipient_id = me and m.sender_id = p.id and m.read_at is null),
    (select max(m.id) from public.messages m where least(m.sender_id, m.recipient_id) = least(me, p.id)
        and greatest(m.sender_id, m.recipient_id) = greatest(me, p.id))
  from rel r
  join public.profiles p on p.id = r.other
  left join public.presence pr on pr.user_id = p.id
  order by p.display_name;
end $$;

-- presence heartbeat uses server time
create function private.stamp_presence() returns trigger language plpgsql set search_path = '' as $$
begin new.last_seen := now(); return new; end $$;
create trigger presence_stamp before update on public.presence for each row execute function private.stamp_presence();

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.mfa_ok(), private.can_see(uuid), private.are_friends(uuid, uuid) to authenticated;
grant execute on function public.username_available(text) to anon, authenticated;
grant execute on function public.email_for_username(text) to service_role;
grant execute on function public.send_friend_request(text, text), public.respond_friend_request(uuid, boolean),
  public.remove_friend(uuid), public.block_user(text), public.unblock_user(uuid), public.mark_read(uuid),
  public.get_social() to authenticated;

-- ---------- avatars ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png','image/jpeg','image/webp','image/gif']);
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok()));
create policy avatars_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok()));

alter publication supabase_realtime add table public.messages, public.friendships;
