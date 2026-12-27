alter table public.spaces
  add column about text not null default '' check (char_length(about) <= 160),
  add column colour text not null default '#7a5cc9' check (colour ~ '^#[0-9a-f]{6}$'),
  add column icon_path text check (icon_path is null or (icon_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|png|jpeg)$'));
alter table public.channels
  add column kind text not null default 'text' check (kind in ('text', 'voice')),
  add column locked boolean not null default false;
alter table public.posts add column pinned boolean not null default false;
create index posts_pinned on public.posts (channel_id) where pinned;

insert into public.channels (space_id, name, kind)
  select id, 'hangout', 'voice' from public.spaces where kind = 'server' on conflict do nothing;

create function private.add_hangout() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'server' then
    insert into public.channels (space_id, name, kind) values (new.id, 'hangout', 'voice');
  end if;
  return new;
end $$;
create trigger spaces_hangout after insert on public.spaces for each row execute function private.add_hangout();

create or replace function private.share_group(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.space_members x
    join public.space_members y on y.space_id = x.space_id
    where x.user_id = a and y.user_id = b) $$;

create function private.can_write(channel bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.channels c
    join public.spaces s on s.id = c.space_id
    join public.space_members m on m.space_id = s.id and m.user_id = auth.uid()
    where c.id = channel and c.kind = 'text' and (not c.locked or s.owner_id = auth.uid())) $$;
revoke execute on function private.can_write(bigint) from public, anon;
grant execute on function private.can_write(bigint) to authenticated;

drop policy posts_insert on public.posts;
create policy posts_insert on public.posts for insert to authenticated with check (
  sender_id = (select auth.uid()) and private.can_write(channel_id) and private.can_post() and private.mfa_ok() and private.posts_recent() < 15);

create function private.require_owner(space bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if not exists (select 1 from public.spaces s where s.id = space and s.owner_id = me) then
    raise exception 'Only the owner can do that.';
  end if;
end $$;
revoke execute on function private.require_owner(bigint) from public, anon, authenticated;

create function public.update_space(space bigint, name text, about text, colour text, icon_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(space);
  if not private.can_post() then raise exception 'You can''t do that right now.'; end if;
  if icon_path is not null and split_part(icon_path, '/', 1) <> auth.uid()::text
     and icon_path is distinct from (select s.icon_path from public.spaces s where s.id = space) then
    raise exception 'That picture isn''t yours.';
  end if;
  update public.spaces s set name = btrim(update_space.name), about = btrim(update_space.about),
    colour = lower(update_space.colour), icon_path = update_space.icon_path where s.id = space;
end $$;

drop function public.create_channel(bigint, text);
create function public.add_room(space bigint, name text, kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(space);
  if not private.can_post() then raise exception 'You can''t do that right now.'; end if;
  if (select count(*) from public.channels c where c.space_id = space) >= 12 then raise exception 'You can have up to 12 rooms.'; end if;
  insert into public.channels (space_id, name, kind) values (space, lower(btrim(add_room.name)), add_room.kind);
end $$;

create function public.edit_room(room bigint, name text, locked boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare sp bigint;
begin
  select c.space_id into sp from public.channels c where c.id = room;
  perform private.require_owner(sp);
  if not private.can_post() then raise exception 'You can''t do that right now.'; end if;
  update public.channels c set name = lower(btrim(edit_room.name)), locked = edit_room.locked where c.id = room;
end $$;

create function public.delete_room(room bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare sp bigint; k text;
begin
  select c.space_id, c.kind into sp, k from public.channels c where c.id = room;
  perform private.require_owner(sp);
  if k = 'text' and (select count(*) from public.channels c where c.space_id = sp and c.kind = 'text') <= 1 then
    raise exception 'Keep at least one text room.';
  end if;
  delete from public.channels c where c.id = room;
end $$;

create function public.kick_member(space bigint, member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(space);
  if member = auth.uid() then raise exception 'Use leave instead.'; end if;
  delete from public.space_members m where m.space_id = space and m.user_id = member;
end $$;

create function public.reset_invite(space bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(space);
  update public.spaces s set invite = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)) where s.id = space;
end $$;

create function public.delete_space(space bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(space);
  delete from public.spaces s where s.id = space;
end $$;

create function public.pin_post(post bigint, pin boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); ch bigint; sender uuid; owner uuid; sp bigint;
begin
  select p.channel_id, p.sender_id, s.owner_id, s.id into ch, sender, owner, sp
    from public.posts p join public.channels c on c.id = p.channel_id join public.spaces s on s.id = c.space_id where p.id = post;
  if sp is null or not private.is_member(sp) or me not in (sender, owner) then raise exception 'You can''t pin that.'; end if;
  if pin and (select count(*) from public.posts p where p.channel_id = ch and p.pinned) >= 30 then raise exception 'The board is full.'; end if;
  update public.posts p set pinned = pin where p.id = post;
end $$;

create or replace function public.my_spaces() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'kind', s.kind, 'name', s.name, 'owner_id', s.owner_id,
      'about', s.about, 'colour', s.colour, 'icon_path', s.icon_path,
      'invite', case when s.kind = 'server' then s.invite end,
      'channels', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'locked', c.locked) order by c.id)
        from public.channels c where c.space_id = s.id),
      'members', (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
          'avatar_path', p.avatar_path, 'public_key', p.public_key) order by p.display_name)
        from public.space_members x join public.profiles p on p.id = x.user_id where x.space_id = s.id)
    ) order by s.id)
    from public.spaces s join public.space_members m on m.space_id = s.id and m.user_id = me), '[]'::jsonb);
end $$;

revoke execute on function public.update_space(bigint, text, text, text, text), public.add_room(bigint, text, text), public.edit_room(bigint, text, boolean), public.delete_room(bigint), public.kick_member(bigint, uuid), public.reset_invite(bigint), public.delete_space(bigint), public.pin_post(bigint, boolean) from public, anon;
grant execute on function public.update_space(bigint, text, text, text, text), public.add_room(bigint, text, text), public.edit_room(bigint, text, boolean), public.delete_room(bigint), public.kick_member(bigint, uuid), public.reset_invite(bigint), public.delete_space(bigint), public.pin_post(bigint, boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('icons', 'icons', true, 262144, array['image/webp', 'image/jpeg', 'image/png']);
create function private.icon_count() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects where bucket_id = 'icons' and (storage.foldername(name))[1] = auth.uid()::text $$;
revoke execute on function private.icon_count() from public, anon;
grant execute on function private.icon_count() to authenticated;
create policy icons_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'icons' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok()) and private.icon_count() < 12);
create policy icons_select on storage.objects for select to authenticated using (
  bucket_id = 'icons' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy icons_delete on storage.objects for delete to authenticated using (
  bucket_id = 'icons' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.mfa_ok()));
