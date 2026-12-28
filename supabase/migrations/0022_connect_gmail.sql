-- Host Tracker: "Connect Gmail". One Google script, published once, that each host allows for
-- their own Gmail. It makes the key; the signed-in host then brings that key here to switch it on.

begin;

create function private.mail_connect(key text, ws uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare mine uuid := private.pick_workspace(ws);
begin
  if mine is null or key !~ '^[0-9a-f-]{72}$' then raise exception 'bad key' using errcode = '22023'; end if;
  insert into private.mail_keys (workspace_id, hash) values (mine, sha256(convert_to(mail_connect.key, 'UTF8')))
    on conflict (workspace_id) do update set hash = excluded.hash, created_at = now(), seen_at = null
      where mail_keys.hash <> excluded.hash; -- tapping Finish twice changes nothing
end;
$$;
create function private.mail_disconnect(ws uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.mail_keys where workspace_id = private.pick_workspace(ws);
$$;
create function public.mail_connect(key text, ws uuid) returns void
language sql security invoker set search_path = '' as $$ select private.mail_connect(key, ws) $$;
create function public.mail_disconnect(ws uuid) returns void
language sql security invoker set search_path = '' as $$ select private.mail_disconnect(ws) $$;

revoke all on function private.mail_connect(text, uuid), private.mail_disconnect(uuid), public.mail_connect(text, uuid), public.mail_disconnect(uuid) from public, anon, authenticated;
grant execute on function private.mail_connect(text, uuid), private.mail_disconnect(uuid), public.mail_connect(text, uuid), public.mail_disconnect(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
