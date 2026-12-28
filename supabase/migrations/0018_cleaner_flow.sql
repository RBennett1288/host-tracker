-- Host Tracker: the cleaner's workflow from start to finish. They confirm a job they're
-- given (or hand it back), see how each room should look, and send a report with any
-- photos the host asked for. If no report arrives within 24 hours, everyone hears.

begin;

-- ---------------------------------------------------------------- confirming

alter table public.cleans
  add column confirmed_at timestamptz,       -- the cleaner said "yes, I'll be there"
  add column report_off boolean not null default false, -- the host doesn't need a report for this one
  add column day_told_at timestamptz,        -- reminded on the morning
  add column late_told_at timestamptz,       -- the 24 hour alert went out
  add column late_mail_at timestamptz,       -- its email went out
  add column late_tried_at timestamptz;
grant select (confirmed_at, report_off), update (report_off) on public.cleans to authenticated;
-- Cleans from before this existed don't set off alerts.
update public.cleans set report_off = true where clean_date < current_date;
create index on public.cleans (clean_date) where cleaner_id is not null;

create function private.new_clean_facts() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.confirmed_at := null; new.day_told_at := null; new.late_told_at := null; new.late_mail_at := null; new.late_tried_at := null;
  if new.clean_date <> old.clean_date then new.report_off := false; end if;
  return new;
end;
$$;
create trigger new_clean_facts before update of cleaner_id, clean_date on public.cleans
  for each row when (new.cleaner_id is distinct from old.cleaner_id or new.clean_date <> old.clean_date)
  execute function private.new_clean_facts();

-- Yes: they'll be there. No: it goes back to the host, marked as something they can't do.
create function private.confirm_job(clean uuid, coming boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c public.cleans;
begin
  if not private.my_job(clean) then return false; end if;
  select * into c from public.cleans where id = clean for update;
  if c.done_at is not null or c.clean_date < private.today(c.workspace_id) or not private.my_job(clean) then return false; end if;
  if coming then
    update public.cleans set confirmed_at = coalesce(confirmed_at, now()) where id = clean;
    if c.confirmed_at is null then
      perform private.push_hosts(c.workspace_id, k.name || ' confirmed ' || p.name, private.push_day(c.clean_date) || '. They''ll be there.', '/cleaning')
        from public.cleaners k, public.properties p where k.id = c.cleaner_id and p.id = c.property_id;
    end if;
    return true;
  end if;
  update public.cleans set cleaner_id = null where id = clean;
  perform set_config('app.handed_back', clean::text, true);
  -- Taken out first, so saying it again still counts as news.
  delete from public.clean_availability a where a.clean_id = clean and a.cleaner_id = c.cleaner_id;
  insert into public.clean_availability (workspace_id, clean_id, cleaner_id, free) values (c.workspace_id, clean, c.cleaner_id, false);
  perform set_config('app.handed_back', '', true);
  return true;
end;
$$;

-- ---------------------------------------------------------------- how each room should look

create table public.clean_guides (
  property_id uuid primary key,
  workspace_id uuid not null,
  notes text not null default '' check (length(notes) <= 3000),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.clean_guides (workspace_id, property_id);
create table public.clean_rooms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  position int not null default 1000,
  title text not null check (length(btrim(title)) between 1 and 60),
  body text not null default '' check (length(body) <= 1000),
  photos text[] not null default '{}' check (cardinality(photos) <= 4),
  ask_photo boolean not null default false, -- the report needs a photo of this room
  created_at timestamptz not null default now(),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.clean_rooms (workspace_id, property_id);

do $$
declare t text;
begin
  foreach t in array array['clean_guides', 'clean_rooms'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- The booked cleaner can open the photos for that home, and only those.
create function private.room_shows(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.clean_rooms r
    join public.cleans c on c.property_id = r.property_id
    where r.workspace_id::text = split_part(path, '/', 1) and path = any (r.photos)
      and c.clean_date >= private.today(c.workspace_id) - 7 and private.my_job(c.id));
$$;
create policy "cleaner sees room photos" on storage.objects for select to authenticated
  using (bucket_id = 'property-photos' and private.room_shows(name));

CREATE OR REPLACE FUNCTION private.job(c cleans, k cleaners)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', c.id, 'property', p.name, 'town', p.town, 'date', c.clean_date,
    'checkin', p.checkin_time, 'checkout', p.checkout_time, 'hours', p.clean_hours,
    'guests', b.guests, 'dog', b.dog,
    'same', coalesce(n.checkin = c.clean_date, false), 'next_guests', n.guests, 'next_dog', coalesce(n.dog, false),
    'mine', c.cleaner_id is not distinct from k.id,
    'closed', exists (select 1 from public.closeouts o where o.clean_id = c.id),
    'confirmed', c.confirmed_at is not null,
    'free', (select a.free from public.clean_availability a where a.clean_id = c.id and a.cleaner_id = k.id),
    'host', w.host_name, 'today', private.today(w.id), 'zone', w.time_zone)
  from public.properties p
  join public.workspaces w on w.id = p.workspace_id
  join public.bookings b on b.id = c.booking_id
  left join lateral (
    select x.checkin, x.guests, x.dog from public.bookings x
    where x.property_id = c.property_id and x.id <> c.booking_id and x.checkin >= c.clean_date
      and x.cancelled_at is null and not x.hidden
    order by x.checkin limit 1) n on true
  where p.id = c.property_id;
$function$;

CREATE OR REPLACE FUNCTION private.job_sheet(clean uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.job(c, k) || jsonb_build_object(
    'entry', case when c.clean_date = private.today(c.workspace_id) then v.entry_notes end,
    'can_close', private.can_close(c.id),
    'folder', c.workspace_id || '/' || c.id,
    'stock', (select coalesce(jsonb_agg(s.name order by s.created_at), '[]') from public.stock_items s where s.property_id = c.property_id),
    'bins', jsonb_build_object('day', n.collection_day, 'weekly', n.weekly, 'alt', n.alternating,
      'altFirst', n.alternate_first, 'altDate', coalesce(n.alternate_week_of::text, '')),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'section', i.section, 'body', i.body)
        order by i.position, i.created_at), '[]') from public.checklist_items i where i.property_id = c.property_id),
    'notes', coalesce((select g.notes from public.clean_guides g where g.property_id = c.property_id), ''),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'body', r.body, 'photos', r.photos, 'ask_photo', r.ask_photo)
        order by r.position, r.created_at), '[]') from public.clean_rooms r where r.property_id = c.property_id),
    'ticks', (select coalesce(jsonb_agg(t.item_id), '[]') from public.clean_ticks t where t.clean_id = c.id))
  from public.cleans c
  join public.cleaners k on k.id = c.cleaner_id
  left join public.property_private v on v.property_id = c.property_id
  left join public.property_bins n on n.property_id = c.property_id
  where c.id = clean and private.my_job(clean);
$function$;

-- ---------------------------------------------------------------- the report

alter table public.closeouts drop constraint closeouts_photos_check;
alter table public.closeouts add constraint closeouts_photos_check check (cardinality(photos) <= 40),
  add column photo_rooms text[] not null default '{}'; -- the room each photo is of, or ''

CREATE OR REPLACE FUNCTION private.can_add_photo(path text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p text[] := string_to_array(path, '/');
begin
  if path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  return exists (select 1 from public.cleans where id = p[2]::uuid and workspace_id = p[1]::uuid)
    and private.can_close(p[2]::uuid)
    -- some spare for tries that failed part-way
    and (select count(*) from storage.objects where bucket_id = 'clean-photos' and name like p[1] || '/' || p[2] || '/%') < 80;
end;
$function$;

drop function public.close_job(uuid, text[], boolean, text, text, text[], text, text[], text);
drop function private.close_job(uuid, text[], boolean, text, text, text[], text, text[], text);
CREATE OR REPLACE FUNCTION private.close_job(clean uuid, restock text[], damage boolean, damage_text text, notes text, photos text[], guest_condition text, guest_ticks text[], guest_note text, rooms uuid[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.cleans;
  items text[];
  names text[];
begin
  if not private.my_job(clean) then return false; end if;
  -- Two taps at once wait for each other here.
  select * into c from public.cleans where id = clean for update;
  -- Sent twice because the first answer got lost: it's already in.
  if exists (select 1 from public.closeouts where clean_id = clean) then return true; end if;
  if not private.can_close(clean) then return false; end if;

  -- Tidy names, dropping blanks and repeats.
  select coalesce(array_agg(t.name order by t.n), '{}') into items from (
    select distinct on (lower(x.name)) x.name, x.n
    from (select left(btrim(r.name), 80) as name, r.n from unnest(restock) with ordinality as r (name, n)) x
    where x.name <> '' order by lower(x.name), x.n limit 100) t;

  if exists (select 1 from unnest(photos) as f (path) where f.path not like c.workspace_id || '/' || c.id || '/%'
      or not exists (select 1 from storage.objects o where o.bucket_id = 'clean-photos' and o.name = f.path)) then
    raise exception 'Not a photo of this clean';
  end if;

  -- Which room each photo is of, matched by place in the list.
  select coalesce(array_agg(coalesce(r.title, '') order by f.n), '{}') into names
    from unnest(close_job.photos) with ordinality as f (path, n)
    left join public.clean_rooms r on r.id = rooms[f.n] and r.property_id = c.property_id;
  if exists (select 1 from public.clean_rooms r where r.property_id = c.property_id and r.ask_photo
      and not exists (select 1 from generate_subscripts(close_job.photos, 1) i where rooms[i] = r.id)) then
    raise exception 'photo missing' using errcode = 'HT001';
  end if;

  insert into public.closeouts (clean_id, workspace_id, property_id, cleaner_name, clean_date, restock, damage, damage_text, notes, photos,
      guest_condition, guest_ticks, guest_note, photo_rooms)
    select c.id, c.workspace_id, c.property_id, k.name, c.clean_date, items, damage,
      case when damage then btrim(damage_text) else '' end, btrim(notes), photos,
      guest_condition, array(select distinct t from unnest(guest_ticks) t), btrim(guest_note), names
    from public.cleaners k where k.id = c.cleaner_id;
  update public.cleans set done_at = coalesce(done_at, now()) where id = c.id;

  update public.stock_items s set have = least(s.have, s.low)
    where s.property_id = c.property_id and lower(btrim(s.name)) in (select lower(i) from unnest(items) i);
  insert into public.stock_items (workspace_id, property_id, name, low, have)
    select c.workspace_id, c.property_id, i.name, 1, 1 from unnest(items) as i (name)
    where not exists (select 1 from public.stock_items s where s.property_id = c.property_id and lower(btrim(s.name)) = lower(i.name));
  return true;
end;
$function$;

-- ---------------------------------------------------------------- reminders

CREATE OR REPLACE FUNCTION private.push_answer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record;
begin
  if tg_op = 'UPDATE' and old.free = new.free then return null; end if;
  select k.name as who, p.name as home, c.clean_date into r from public.cleans c join public.properties p on p.id = c.property_id
    join public.cleaners k on k.id = new.cleaner_id where c.id = new.clean_id;
  perform private.push_hosts(new.workspace_id, r.who || case when new.free then ' can clean ' else ' can''t clean ' end || r.home, private.push_day(r.clean_date) || case when new.free then '. Tap to give them the job.'
    when current_setting('app.handed_back', true) = new.clean_id::text then '. They had this clean, so it needs someone else.' else '' end, '/cleaning');
  return null;
end;
$function$;

-- When a clean should be over, where the home is.
create function private.clean_end(c public.cleans) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select (c.clean_date + p.checkout_time) at time zone w.time_zone + p.clean_hours * interval '1 hour'
  from public.properties p join public.workspaces w on w.id = p.workspace_id where p.id = c.property_id;
$$;

-- Runs every hour. On the morning of a clean the cleaner is reminded. A day after it should
-- have finished with no report, they and the host both hear, once. Returns whose need sending.
create function private.clean_alerts() returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare r record; told uuid[] := '{}';
begin
  for r in
    select c.id, c.workspace_id as ws, p.name as home, k.user_id
    from public.cleans c
    join public.workspaces w on w.id = c.workspace_id
    join public.properties p on p.id = c.property_id
    join private.cleaner_homes h on h.cleaner_id = c.cleaner_id and h.property_id = c.property_id
    join public.cleaners k on k.id = c.cleaner_id and k.user_id is not null
    where c.clean_date between current_date - 1 and current_date + 1 and c.clean_date = (now() at time zone w.time_zone)::date
      and c.done_at is null and c.day_told_at is null and extract(hour from now() at time zone w.time_zone) between 7 and 19
      and not exists (select 1 from public.closeouts o where o.clean_id = c.id)
    for update of c skip locked
  loop
    update public.cleans set day_told_at = now() where id = r.id;
    insert into private.push_queue (device_id, title, body, url)
      select d.id, 'Clean today: ' || r.home, 'Your checklist and how to get in are ready.', '/jobs/' || r.id from public.push_devices d where d.user_id = r.user_id;
    told := told || r.ws;
  end loop;
  for r in
    select c.id, c.workspace_id as ws, c.clean_date, p.name as home, k.name as who, k.user_id
    from public.cleans c
    join public.properties p on p.id = c.property_id
    join private.cleaner_homes h on h.cleaner_id = c.cleaner_id and h.property_id = c.property_id
    join public.cleaners k on k.id = c.cleaner_id and k.user_id is not null
    where c.clean_date between current_date - 7 and current_date and not c.report_off and c.late_told_at is null
      and private.clean_end(c) < now() - interval '24 hours'
      and not exists (select 1 from public.closeouts o where o.clean_id = c.id)
    for update of c skip locked
  loop
    update public.cleans set late_told_at = now() where id = r.id;
    perform private.push_hosts(r.ws, 'No report yet: ' || r.home, r.who || ' hasn''t sent the report for ' || private.push_day(r.clean_date) || '.', '/cleaning');
    insert into private.push_queue (device_id, title, body, url)
      select d.id, 'Report needed: ' || r.home, 'Your report for ' || private.push_day(r.clean_date) || ' hasn''t been sent. It takes a minute.', '/jobs/' || r.id from public.push_devices d where d.user_id = r.user_id;
    told := told || r.ws;
  end loop;
  return told;
end;
$$;

-- The same news by email, for people without notifications.
create function private.late_mail_due(ws uuid) returns setof public.cleans
language sql stable security definer set search_path = '' as $$
  select c.* from public.cleans c
  where c.workspace_id = ws and c.late_told_at is not null and c.late_mail_at is null and not c.report_off and c.cleaner_id is not null
    and c.clean_date >= private.today(ws) - 7 and (c.late_tried_at is null or c.late_tried_at < now() - interval '6 hours')
    and not exists (select 1 from public.closeouts o where o.clean_id = c.id);
$$;
create function private.late_mail_take(token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ws uuid := private.sync_workspace(token); ids uuid[];
begin
  perform 1 from public.workspaces where id = ws for update; -- two senders wait for each other
  select array_agg(id) into ids from private.late_mail_due(ws);
  if ids is null then return null; end if;
  update public.cleans set late_tried_at = now() where id = any (ids);
  return (select jsonb_agg(jsonb_build_object('id', c.id, 'home', p.name, 'date', c.clean_date, 'cleaner', k.name, 'cleaner_email', k.email,
      'host', w.host_name, 'host_email', u.email) order by c.clean_date)
    from public.cleans c join public.workspaces w on w.id = c.workspace_id join auth.users u on u.id = w.owner_id
    join public.properties p on p.id = c.property_id join public.cleaners k on k.id = c.cleaner_id where c.id = any (ids));
end;
$$;
create function private.late_mail_sent(token text, clean uuid) returns void
language sql security definer set search_path = '' as $$
  update public.cleans set late_mail_at = now() where id = clean and workspace_id = private.sync_workspace(token) and late_tried_at is not null;
$$;

CREATE OR REPLACE FUNCTION private.start_sync(app_url text)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  ws uuid;
  n int := 0;
  told uuid[] := private.clean_alerts();
begin
  for ws in
    select w.id from public.workspaces w
    where exists (select 1 from public.property_private v where v.workspace_id = w.id
        and (v.ical_airbnb <> '' or v.ical_booking <> '' or v.ical_stayz <> ''))
      or exists (select 1 from private.job_mail_due(w.id))
      or exists (select 1 from private.upkeep_mail_due(w.id))
      or exists (select 1 from private.late_mail_due(w.id))
      or w.id = any (told)
  loop
    perform net.http_post(
      url := app_url || '/api/sync',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-token', private.new_sync_token(ws)),
      timeout_milliseconds := 60000);
    n := n + 1;
  end loop;
  return n;
end;
$function$;

-- ---------------------------------------------------------------- who may call what

revoke all on function private.new_clean_facts(), private.confirm_job(uuid, boolean), private.room_shows(text), private.clean_end(public.cleans),
  private.clean_alerts(), private.late_mail_due(uuid), private.late_mail_take(text), private.late_mail_sent(text, uuid),
  private.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[]) from public;
grant execute on function private.confirm_job(uuid, boolean), private.room_shows(text),
  private.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[]) to authenticated;
grant execute on function private.late_mail_take(text), private.late_mail_sent(text, uuid) to anon, authenticated;

create function public.confirm_job(clean uuid, coming boolean) returns boolean
language sql security invoker set search_path = '' as $$ select private.confirm_job(clean, coming) $$;
create function public.close_job(clean uuid, restock text[], damage boolean, damage_text text, notes text, photos text[],
  guest_condition text default '', guest_ticks text[] default '{}', guest_note text default '', rooms uuid[] default '{}') returns boolean
language sql security invoker set search_path = '' as $$
  select private.close_job(clean, restock, damage, damage_text, notes, photos, guest_condition, guest_ticks, guest_note, rooms) $$;
create function public.late_mail_take(token text) returns jsonb
language sql security invoker set search_path = '' as $$ select private.late_mail_take(token) $$;
create function public.late_mail_sent(token text, clean uuid) returns void
language sql security invoker set search_path = '' as $$ select private.late_mail_sent(token, clean) $$;
revoke all on function public.confirm_job(uuid, boolean), public.late_mail_take(text), public.late_mail_sent(text, uuid),
  public.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[]) from public, anon, authenticated;
grant execute on function public.confirm_job(uuid, boolean), public.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[]) to authenticated;
grant execute on function public.late_mail_take(text), public.late_mail_sent(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
