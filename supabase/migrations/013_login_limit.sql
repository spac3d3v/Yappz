create table private.login_attempts (
  name text not null,
  ip text not null,
  at timestamptz not null default now()
);
create index login_attempts_ip on private.login_attempts (ip, name);
alter table private.login_attempts enable row level security;

create function public.login_allowed(name text, client_ip text) returns boolean
language plpgsql security definer set search_path to '' as $$
declare uname text := lower(btrim(login_allowed.name));
begin
  perform pg_advisory_xact_lock(hashtext('yappz_login:' || client_ip));
  delete from private.login_attempts a where a.at < now() - interval '15 minutes';
  if (select count(*) from private.login_attempts a where a.ip = client_ip and a.name = uname) >= 8
     or (select count(*) from private.login_attempts a where a.ip = client_ip) >= 30 then
    return false;
  end if;
  insert into private.login_attempts (name, ip) values (uname, client_ip);
  return true;
end $$;

create function public.login_succeeded(name text, client_ip text) returns void
language sql security definer set search_path to '' as $$
  delete from private.login_attempts a where a.ip = client_ip and a.name = lower(btrim(login_succeeded.name));
$$;

revoke all on function public.login_allowed(text, text), public.login_succeeded(text, text) from public, anon, authenticated;
grant execute on function public.login_allowed(text, text), public.login_succeeded(text, text) to service_role;
