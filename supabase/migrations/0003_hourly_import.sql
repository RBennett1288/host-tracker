-- Host Tracker, step 2: the hourly timer for calendar imports.
-- Every hour Supabase nudges the app once per host, each with its own token that
-- opens only that host's calendars and stops working after 10 minutes.
-- For a copy of this app at another address, change the address on the last line.

begin;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create function private.start_sync(app_url text) returns int
language plpgsql set search_path = '' as $$
declare
  ws uuid;
  n int := 0;
begin
  for ws in
    select distinct v.workspace_id from public.property_private v
    where v.ical_airbnb <> '' or v.ical_booking <> '' or v.ical_stayz <> ''
  loop
    perform net.http_post(
      url := app_url || '/api/sync',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-token', private.new_sync_token(ws)),
      timeout_milliseconds := 60000);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.start_sync(text) from public;

select cron.schedule('import-calendars', '7 * * * *',
  $$select private.start_sync('https://host-tracker-blond.vercel.app')$$);

commit;
