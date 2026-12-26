-- encrypted messages are longer than the text inside them
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%content%';
  execute format('alter table public.messages drop constraint %I', c);
end $$;
alter table public.messages add constraint messages_content_check
  check (btrim(content) <> '' and char_length(content) <= case when content like 'e2:%' then 12000 else 2000 end);

create or replace function public.edit_message(message bigint, body text) returns public.messages
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); r public.messages; most int := 2000;
begin
  if not private.mfa_ok() or not private.can_post() then raise exception 'You cannot edit messages right now.'; end if;
  if body like 'e2:%' then most := 12000; end if;
  if body is null or btrim(body) = '' or char_length(body) > most then raise exception 'That message is too long or empty.'; end if;
  if body like 'yappz-%' then raise exception 'That message is not allowed.'; end if;
  update public.messages m set content = body, edited_at = now()
    where m.id = message and m.sender_id = me and m.content not like 'yappz-%' and (m.content not like 'e2:%' or body like 'e2:%')
      and private.are_friends(m.sender_id, m.recipient_id)
    returning * into r;
  if r.id is null then raise exception 'That message cannot be edited.'; end if;
  return r;
end $$;

do $$ declare d text := pg_get_functiondef('public.quests()'::regprocedure); begin
  d := replace(d, 'select count(*), count(*) filter (where content like ''yappz-%'') into sent, pics from public.messages where sender_id = me;',
    'select count(*) into sent from public.messages where sender_id = me;
  select count(*) into pics from storage.objects where bucket_id = ''chat'' and (storage.foldername(name))[1] = me::text;');
  if d not like '%into pics from storage%' then raise exception 'quests not updated'; end if;
  execute d;
end $$;

alter table public.profiles add column public_key jsonb;
create table private.user_keys (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  wrapped text not null, salt text not null, iv text not null, reset_hash text not null,
  updated_at timestamptz not null default now()
);
create function public.set_keys(public_key jsonb, wrapped text, salt text, iv text, verifier text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if coalesce(public_key ->> 'kty', '') <> 'EC' or coalesce(public_key ->> 'crv', '') <> 'P-256' or public_key ? 'd' or length(public_key::text) > 400
     or length(wrapped) > 600 or length(salt) > 64 or length(iv) > 64 or length(verifier) <> 64 then
    raise exception 'Bad key.';
  end if;
  insert into private.user_keys (user_id, wrapped, salt, iv, reset_hash)
    values (me, set_keys.wrapped, set_keys.salt, set_keys.iv, encode(sha256(convert_to(set_keys.verifier, 'utf8')), 'hex'))
    on conflict (user_id) do update set wrapped = excluded.wrapped, salt = excluded.salt, iv = excluded.iv, reset_hash = excluded.reset_hash, updated_at = now();
  update public.profiles p set public_key = set_keys.public_key where p.id = me;
end $$;
create function public.my_keys() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  return (select jsonb_build_object('wrapped', k.wrapped, 'salt', k.salt, 'iv', k.iv) from private.user_keys k where k.user_id = me);
end $$;

create table private.reset_attempts (name text not null, ip text not null, at timestamptz not null default now());
create function public.reset_check(name text, verifier text, client_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare who uuid; uname text := lower(btrim(reset_check.name));
begin
  perform pg_advisory_xact_lock(hashtext('yappz_reset'));
  delete from private.reset_attempts a where a.at < now() - interval '1 hour';
  if (select count(*) from private.reset_attempts a where a.name = uname) >= 5
     or (select count(*) from private.reset_attempts a where a.ip = client_ip) >= 10 then
    return jsonb_build_object('limited', true);
  end if;
  select p.id into who from public.profiles p join private.user_keys k on k.user_id = p.id
    where p.username = uname and k.reset_hash = encode(sha256(convert_to(reset_check.verifier, 'utf8')), 'hex');
  if who is null then
    insert into private.reset_attempts (name, ip) values (uname, client_ip);
  else
    insert into public.account_standing (user_id, kicked_at) values (who, now()) on conflict (user_id) do update set kicked_at = now();
  end if;
  return jsonb_build_object('user', who);
end $$;

create table private.site_settings (one boolean primary key default true check (one), invite_only boolean not null default false);
insert into private.site_settings default values;
create table private.invites (code text primary key, uses int not null default 0, created_at timestamptz not null default now());

create function public.invite_required() returns boolean
language sql stable security definer set search_path = '' as $$ select invite_only from private.site_settings $$;
create function public.invite_ok(code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not s.invite_only or exists (select 1 from private.invites i where i.code = upper(btrim(invite_ok.code))) from private.site_settings s $$;

create function public.admin_invite(action text default 'list', code text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if private.staff_rank(me) < 2 then raise exception 'Not allowed.'; end if;
  if action = 'create' then
    insert into private.invites (code) values (upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)));
  elsif action = 'delete' then
    delete from private.invites i where i.code = admin_invite.code;
  elsif action in ('on', 'off') then
    update private.site_settings s set invite_only = (action = 'on') where s.one;
  end if;
  return jsonb_build_object('required', public.invite_required(),
    'codes', coalesce((select jsonb_agg(jsonb_build_object('code', i.code, 'uses', i.uses) order by i.created_at desc) from private.invites i), '[]'::jsonb));
end $$;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uname text := lower(btrim(coalesce(new.raw_user_meta_data->>'username', '')));
  born date := (new.raw_user_meta_data->>'dob')::date;
begin
  if born is null or born > (current_date - interval '13 years') then
    raise exception 'You must be at least 13 to sign up.';
  end if;
  if (select invite_only from private.site_settings) then
    update private.invites set uses = uses + 1 where code = upper(btrim(coalesce(new.raw_user_meta_data->>'invite', '')));
    if not found then raise exception 'A valid invite code is needed.'; end if;
  end if;
  insert into public.profiles (id, username, display_name) values (new.id, uname, uname);
  insert into public.user_settings (user_id) values (new.id);
  insert into public.presence (user_id) values (new.id);
  insert into private.birthdates (user_id, dob) values (new.id, born);
  update auth.users set raw_user_meta_data = raw_user_meta_data - 'dob' - 'invite' where id = new.id;
  return new;
end $$;

create table public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('bug', 'idea', 'other')),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
create function private.feedback_today() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from public.feedback where user_id = auth.uid() and created_at > now() - interval '1 day' $$;
revoke execute on function private.feedback_today() from public, anon;
grant execute on function private.feedback_today() to authenticated;
grant select, delete on public.feedback to authenticated;
grant insert (user_id, kind, body) on public.feedback to authenticated;
create policy feedback_insert on public.feedback for insert to authenticated
  with check (user_id = (select auth.uid()) and private.feedback_today() < 20);
create policy feedback_select on public.feedback for select to authenticated using ((select private.is_admin()));
create policy feedback_delete on public.feedback for delete to authenticated using ((select private.is_admin()));
create policy require_mfa on public.feedback as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));

create function public.owner_backup() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if private.staff_rank(me) < 3 then raise exception 'Only the owner can do this.'; end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'Turn on two-factor authentication first, then log in again.'; end if;
  return jsonb_build_object('made_at', now(),
    'profiles', (select coalesce(jsonb_agg(t), '[]') from public.profiles t),
    'friendships', (select coalesce(jsonb_agg(t), '[]') from public.friendships t),
    'blocks', (select coalesce(jsonb_agg(t), '[]') from public.blocks t),
    'messages', (select coalesce(jsonb_agg(t order by t.id), '[]') from public.messages t),
    'badges', (select coalesce(jsonb_agg(t), '[]') from public.user_badges t),
    'cosmetics', (select coalesce(jsonb_agg(t), '[]') from public.custom_cosmetics t),
    'ranks', (select coalesce(jsonb_agg(t), '[]') from public.ranks t),
    'user_ranks', (select coalesce(jsonb_agg(t), '[]') from public.user_ranks t));
end $$;

revoke execute on function public.set_keys(jsonb, text, text, text, text), public.my_keys(), public.reset_check(text, text, text),
  public.invite_required(), public.invite_ok(text), public.admin_invite(text, text), public.owner_backup() from public, anon, authenticated;
grant execute on function public.set_keys(jsonb, text, text, text, text), public.my_keys(), public.admin_invite(text, text), public.owner_backup() to authenticated;
grant execute on function public.invite_required() to anon, authenticated, service_role;
grant execute on function public.reset_check(text, text, text), public.invite_ok(text) to service_role;

do $$ declare d text := pg_get_functiondef('public.reset_check(text,text,text)'::regprocedure); begin
  d := replace(d, 'set kicked_at = now();', 'set kicked_at = now();
    delete from auth.sessions s where s.user_id = who;');
  if d not like '%auth.sessions%' then raise exception 'not updated'; end if;
  execute d;
end $$;
