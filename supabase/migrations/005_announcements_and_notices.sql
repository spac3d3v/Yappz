create table public.announcements (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to authenticated;
create policy announcements_select on public.announcements for select to authenticated using ((select private.mfa_ok()));

create function public.admin_announce(title text, body text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if private.staff_rank(me) < 2 then raise exception 'Admins only.'; end if;
  insert into public.announcements (title, body) values (btrim(title), btrim(body));
  insert into public.mod_log (actor_id, action, detail) values (me, 'announce', left(title, 200));
end $$;
create function public.admin_unannounce(announcement bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user();
begin
  if private.staff_rank(me) < 2 then raise exception 'Admins only.'; end if;
  delete from public.announcements where id = announcement;
end $$;
revoke execute on function public.admin_announce(text, text), public.admin_unannounce(bigint) from public, anon;
grant execute on function public.admin_announce(text, text), public.admin_unannounce(bigint) to authenticated;

-- keep the reason for a kick so it can be shown to the person
create function private.kick_reason() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.action = 'kick' then
    update public.account_standing set last_reason = new.detail where user_id = new.target_id;
  end if;
  return new;
end $$;
create trigger mod_log_kick after insert on public.mod_log for each row execute function private.kick_reason();

alter publication supabase_realtime add table public.announcements, public.account_standing;;
