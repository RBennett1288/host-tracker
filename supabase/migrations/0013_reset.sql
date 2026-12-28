-- Host Tracker: the owner can wipe everything and start again. Managers can't.

create policy "owner deletes clean photos" on storage.objects for delete to authenticated
  using (bucket_id = 'clean-photos' and exists (
    select 1 from public.workspaces w where w.id::text = split_part(name, '/', 1) and w.owner_id = (select auth.uid())));

-- Photos aren't tied to the tables, so they're listed here and deleted first.
create function public.reset_photos(ws uuid) returns table (bucket text, path text)
language sql stable security invoker set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id in ('property-photos', 'clean-photos', 'receipts') and o.name like ws::text || '/%'
    and exists (select 1 from public.workspaces w where w.id = ws and w.owner_id = (select auth.uid()))
  limit 500;
$$;

-- Everything a host has hangs off their workspace, so it all goes with it. A new
-- empty one takes its place in the same step, which puts them back at first set-up.
create function private.reset_workspace(ws uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare fresh uuid;
begin
  delete from public.workspaces where id = ws and owner_id = (select auth.uid());
  if not found then raise exception 'not the owner' using errcode = '42501'; end if;
  insert into public.workspaces (owner_id) values ((select auth.uid())) returning id into fresh;
  return fresh;
end $$;
create function public.reset_workspace(ws uuid) returns uuid
language sql security invoker set search_path = '' as $$ select private.reset_workspace(ws) $$;

revoke all on function private.reset_workspace(uuid), public.reset_workspace(uuid), public.reset_photos(uuid) from public, anon, authenticated;
grant execute on function private.reset_workspace(uuid), public.reset_workspace(uuid), public.reset_photos(uuid) to authenticated;

notify pgrst, 'reload schema';
