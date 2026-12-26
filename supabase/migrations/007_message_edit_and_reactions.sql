alter table public.messages add column edited_at timestamptz, add column reactions jsonb not null default '{}'::jsonb;

create function public.edit_message(message bigint, body text) returns public.messages
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); r public.messages;
begin
  if not private.mfa_ok() or not private.can_post() then raise exception 'You cannot edit messages right now.'; end if;
  if body is null or btrim(body) = '' or char_length(body) > 2000 then raise exception 'Messages need 1 to 2000 characters.'; end if;
  if body like 'yappz-%' then raise exception 'That message is not allowed.'; end if;
  update public.messages m set content = body, edited_at = now()
    where m.id = message and m.sender_id = me and m.content not like 'yappz-%' and private.are_friends(m.sender_id, m.recipient_id)
    returning * into r;
  if r.id is null then raise exception 'That message cannot be edited.'; end if;
  return r;
end $$;

create function public.toggle_reaction(message bigint, emoji text) returns public.messages
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_user(); r public.messages; users jsonb;
begin
  if not private.mfa_ok() or not private.can_post() then raise exception 'You cannot react right now.'; end if;
  if emoji is null or emoji not in ('👍','❤️','😂','😮','😢','🔥','🎉','❄️') then raise exception 'Unknown reaction.'; end if;
  select * into r from public.messages m where m.id = message and me in (m.sender_id, m.recipient_id) for update;
  if r.id is null or not private.are_friends(r.sender_id, r.recipient_id) then raise exception 'Message not found.'; end if;
  users := coalesce(r.reactions -> emoji, '[]'::jsonb);
  users := case when users ? me::text then users - me::text else users || to_jsonb(me::text) end;
  update public.messages m set reactions = case when jsonb_array_length(users) = 0 then m.reactions - emoji else jsonb_set(m.reactions, array[emoji], users) end
    where m.id = message returning * into r;
  return r;
end $$;

revoke execute on function public.edit_message(bigint, text), public.toggle_reaction(bigint, text) from public, anon;
grant execute on function public.edit_message(bigint, text), public.toggle_reaction(bigint, text) to authenticated;
