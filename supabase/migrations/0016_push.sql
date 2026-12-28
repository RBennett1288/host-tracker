-- Host Tracker: phone notifications. Each phone or computer someone switches on is a device.
-- The database decides what's worth a notification and queues it; the app sends the queue.

begin;

create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Only the browser makers' own notification services, because the app posts to this address.
  endpoint text not null unique check (length(endpoint) <= 1000 and endpoint ~ '^https://(fcm\.googleapis\.com|jmt17\.google\.com|[a-z0-9-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  created_at timestamptz not null default now()
);
create index on public.push_devices (user_id);
alter table public.push_devices enable row level security;
create policy "own devices" on public.push_devices for select to authenticated using (user_id = (select auth.uid()));
create policy "remove own devices" on public.push_devices for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.push_devices from anon, authenticated;
grant select (id, user_id, endpoint, created_at), delete on public.push_devices to authenticated;

create table private.push_queue (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.push_devices (id) on delete cascade,
  title text not null,
  body text not null,
  url text not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  tries int not null default 0
);
create index on private.push_queue (device_id);
alter table private.push_queue enable row level security;

-- The queue opens only for the app itself. This holds a fingerprint of the app's password, set
-- once by hand (see README). Hosts and cleaners can't read each other's devices through it.
create table private.push_secret (one boolean primary key default true check (one), fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'));
alter table private.push_secret enable row level security;
revoke all on private.push_queue, private.push_secret from public, anon, authenticated;

-- A phone someone else used to be signed in on moves over to whoever turns it on now.
create function private.push_on(endpoint text, p256dh text, auth text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); made uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  delete from public.push_devices d where d.endpoint = push_on.endpoint;
  -- Twenty is plenty; the oldest makes way.
  delete from public.push_devices d where d.id in (select x.id from public.push_devices x where x.user_id = me order by x.created_at desc offset 19);
  insert into public.push_devices (user_id, endpoint, p256dh, auth) values (me, push_on.endpoint, push_on.p256dh, push_on.auth) returning id into made;
  return made;
end;
$$;
create function private.push_test(device uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from private.push_queue where device_id = device) >= 3 then return true; end if;
  insert into private.push_queue (device_id, title, body, url)
    select d.id, 'Notifications are on', 'This is what they''ll look like.', '/' from public.push_devices d where d.id = device and d.user_id = auth.uid();
  return found;
end;
$$;

create function private.push_app(secret text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.push_secret s where s.fingerprint = encode(sha256(convert_to(secret, 'UTF8')), 'hex')) then
    raise exception 'no' using errcode = '42501';
  end if;
end;
$$;
create function private.push_take(secret text) returns table (id bigint, device_id uuid, endpoint text, p256dh text, auth text, title text, body text, url text)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.push_app(secret);
  -- Old news isn't worth buzzing anyone about.
  delete from private.push_queue q where q.created_at < now() - interval '12 hours' or (q.tries >= 3 and q.claimed_at < now() - interval '5 minutes');
  return query
    with mine as (select q.id from private.push_queue q where q.claimed_at is null or q.claimed_at < now() - interval '5 minutes' order by q.id limit 100 for update skip locked),
    took as (update private.push_queue q set claimed_at = now(), tries = q.tries + 1 from mine where q.id = mine.id returning q.*)
    select t.id, d.id, d.endpoint, d.p256dh, d.auth, t.title, t.body, t.url from took t join public.push_devices d on d.id = t.device_id order by t.id;
end;
$$;
create function private.push_done(secret text, sent bigint[], gone uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.push_app(secret);
  delete from private.push_queue q where q.id = any (sent);
  delete from public.push_devices d where d.id = any (gone);
end;
$$;

-- ------------------------------------------------------ what's worth telling

create function private.push_hosts(ws uuid, title text, body text, url text) returns void
language sql security definer set search_path = '' as $$
  insert into private.push_queue (device_id, title, body, url)
    select d.id, push_hosts.title, push_hosts.body, push_hosts.url from public.push_devices d
    where d.user_id in (select w.owner_id from public.workspaces w where w.id = ws
      union select m.user_id from public.managers m where m.workspace_id = ws and m.user_id is not null);
$$;
create function private.push_day(d date) returns text language sql immutable set search_path = '' as $$ select to_char(d, 'FMDy FMDD FMMon') $$;

-- New bookings and cancellations from the booking sites. Guest names stay off the lock screen.
create function private.push_booking() returns trigger
language plpgsql security definer set search_path = '' as $$
declare home text; site text := case new.source when 'airbnb' then 'Airbnb' when 'booking' then 'Booking.com' when 'stayz' then 'Stayz' end; n int := new.checkout - new.checkin;
begin
  if new.source = 'manual' or new.hidden or new.checkout < private.today(new.workspace_id) then return null; end if;
  if tg_op = 'INSERT' and (new.acked_at is not null or new.cancelled_at is not null) then return null; end if;
  select p.name into home from public.properties p where p.id = new.property_id;
  perform private.push_hosts(new.workspace_id, case tg_op when 'INSERT' then 'New booking at ' else 'Booking cancelled at ' end || home,
    site || ', ' || private.push_day(new.checkin) || ' to ' || private.push_day(new.checkout) || ', ' || n || case n when 1 then ' night' else ' nights' end, '/bookings');
  return null;
end;
$$;
create trigger push_new_booking after insert on public.bookings for each row execute function private.push_booking();
create trigger push_cancelled after update of cancelled_at on public.bookings for each row
  when (old.cancelled_at is null and new.cancelled_at is not null) execute function private.push_booking();

create function private.push_closeout() returns trigger
language plpgsql security definer set search_path = '' as $$
declare home text;
begin
  select p.name into home from public.properties p where p.id = new.property_id;
  perform private.push_hosts(new.workspace_id, case when new.damage then 'Damage reported at ' else 'Clean finished at ' end || home,
    new.cleaner_name || ' has finished the clean.' || case when cardinality(new.restock) > 0 then ' Running low: ' || left(array_to_string(new.restock, ', '), 120) || '.' else '' end, '/cleaning');
  return null;
end;
$$;
create trigger push_closeout after insert on public.closeouts for each row execute function private.push_closeout();

create function private.push_answer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if tg_op = 'UPDATE' and old.free = new.free then return null; end if;
  select k.name as who, p.name as home, c.clean_date into r from public.cleans c join public.properties p on p.id = c.property_id
    join public.cleaners k on k.id = new.cleaner_id where c.id = new.clean_id;
  perform private.push_hosts(new.workspace_id, r.who || case when new.free then ' can clean ' else ' can''t clean ' end || r.home, private.push_day(r.clean_date) || case when new.free then '. Tap to give them the job.' else '' end, '/cleaning');
  return null;
end;
$$;
create trigger push_answer after insert or update of free on public.clean_availability for each row execute function private.push_answer();

-- Cleaners hear about a job at the same moment as the email, so the same pause and checks apply.
create function private.push_job() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb := coalesce(new.told, old.told); zone text;
begin
  if old.told is not null and new.told is not null and (old.told -> 'date', old.told -> 'start', old.told -> 'property') is not distinct from (new.told -> 'date', new.told -> 'start', new.told -> 'property') then return null; end if;
  select w.time_zone into zone from public.workspaces w where w.id = new.workspace_id;
  insert into private.push_queue (device_id, title, body, url)
    select v.id, case when new.told is null then 'Clean cancelled: ' when old.told is null then 'New clean: ' else 'Clean changed: ' end || (d ->> 'property'),
      private.push_day((d ->> 'date')::date) || case when new.told is null then '' else ', from ' || to_char((d ->> 'start')::timestamptz at time zone zone, 'FMHH12:MIam') end, '/jobs'
    from public.cleaners k join public.push_devices v on v.user_id = k.user_id where k.id = new.cleaner_id and k.workspace_id = new.workspace_id;
  return null;
end;
$$;
create trigger push_job after update of told on public.job_mail for each row when (old.told is distinct from new.told) execute function private.push_job();

create function public.push_on(endpoint text, p256dh text, auth text) returns uuid
language sql security invoker set search_path = '' as $$ select private.push_on(endpoint, p256dh, auth) $$;
create function public.push_test(device uuid) returns boolean
language sql security invoker set search_path = '' as $$ select private.push_test(device) $$;
create function public.push_take(secret text) returns table (id bigint, device_id uuid, endpoint text, p256dh text, auth text, title text, body text, url text)
language sql security invoker set search_path = '' as $$ select * from private.push_take(secret) $$;
create function public.push_done(secret text, sent bigint[], gone uuid[]) returns void
language sql security invoker set search_path = '' as $$ select private.push_done(secret, sent, gone) $$;

revoke all on function private.push_on(text, text, text), private.push_test(uuid), private.push_app(text), private.push_take(text), private.push_done(text, bigint[], uuid[]),
  private.push_hosts(uuid, text, text, text), private.push_day(date), private.push_booking(), private.push_closeout(), private.push_answer(), private.push_job() from public;
revoke all on function public.push_on(text, text, text), public.push_test(uuid), public.push_take(text), public.push_done(text, bigint[], uuid[]) from public, anon, authenticated;
grant execute on function private.push_on(text, text, text), public.push_on(text, text, text), private.push_test(uuid), public.push_test(uuid) to authenticated;
grant execute on function private.push_take(text), public.push_take(text), private.push_done(text, bigint[], uuid[]), public.push_done(text, bigint[], uuid[]) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
