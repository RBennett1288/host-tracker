-- Host Tracker, step 2: bookings, cleans, calendar imports, laundry, house lists.
-- Everything here is owner-only for now. Cleaners get their own narrow access to
-- "cleans" in step 3, so that table must never hold guest names, prices or notes.

begin;

-- ---------------------------------------------------------------- tables

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  source text not null default 'manual' check (source in ('manual', 'airbnb', 'booking', 'stayz')),
  uid text not null default '' check (length(uid) <= 300), -- the calendar's own id for the stay
  ref text not null default '' check (length(ref) <= 40),  -- reservation code, when the calendar gives one
  guest_name text not null default '' check (length(guest_name) <= 120),
  checkin date not null,
  checkout date not null,
  guests int check (guests between 1 and 99),
  payout numeric(10,2) check (payout >= 0),
  paid_on date,
  dog boolean not null default false,
  notes text not null default '' check (length(notes) <= 2000),
  acked_at timestamptz,     -- the host has seen it ("Got it")
  gone_at timestamptz,      -- first check where the calendar no longer listed it
  cancelled_at timestamptz,
  hidden boolean not null default false, -- host says it isn't a guest stay
  created_at timestamptz not null default now(),
  check (checkout > checkin),
  check (checkout - checkin <= 400),
  unique (workspace_id, id),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.bookings (workspace_id, property_id, checkout);
create index on public.bookings (property_id, source);

-- One clean per stay, on check-out day. Kept in step by a trigger.
create table public.cleans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  booking_id uuid not null unique,
  clean_date date not null,
  host_cleans boolean not null default false,
  cleaner_id uuid,
  done_at timestamptz,
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade,
  foreign key (workspace_id, booking_id) references public.bookings (workspace_id, id) on delete cascade,
  foreign key (workspace_id, cleaner_id) references public.cleaners (workspace_id, id) on delete set null (cleaner_id)
);
create index on public.cleans (workspace_id, booking_id);
create index on public.cleans (workspace_id, property_id);
create index on public.cleans (workspace_id, cleaner_id);

-- When each calendar link was last checked, and whether it worked.
create table public.feeds (
  property_id uuid not null,
  platform text not null check (platform in ('airbnb', 'booking', 'stayz')),
  workspace_id uuid not null,
  checked_at timestamptz,
  ok_at timestamptz,
  error text not null default '' check (length(error) <= 300),
  primary key (property_id, platform),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.feeds (workspace_id, property_id);

create table public.laundry (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  label text not null check (length(btrim(label)) between 1 and 120),
  bags int not null default 1 check (bags between 1 and 99),
  items text not null default '' check (length(items) <= 300),
  sent_on date not null,
  due_on date not null,
  cost numeric(8,2) check (cost >= 0),
  status text not null default 'out' check (status in ('booked', 'out', 'back')),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.laundry (workspace_id, property_id);

create table public.list_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  kind text not null check (kind in ('reminder', 'buy', 'wish')),
  body text not null check (length(btrim(body)) between 1 and 500),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.list_items (workspace_id, property_id);

create table public.access_codes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  label text not null check (length(btrim(label)) between 1 and 80),
  code text not null default '' check (length(code) <= 40),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.access_codes (workspace_id, property_id);

create table public.stock_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 80),
  unit text not null default '' check (length(unit) <= 30),
  low int not null default 1 check (low between 0 and 999),
  have int not null default 0 check (have between 0 and 999),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.stock_items (workspace_id, property_id);

-- ------------------------------------------------------ row-level security

do $$
declare t text;
begin
  foreach t in array array['bookings', 'cleans', 'feeds', 'laundry', 'list_items', 'access_codes', 'stock_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select, insert, update, delete on public.bookings, public.laundry, public.list_items,
  public.access_codes, public.stock_items to authenticated;
-- The database looks after which cleans exist; hosts only say who and when finished.
grant select on public.cleans, public.feeds to authenticated;
grant update (host_cleans, cleaner_id, done_at) on public.cleans to authenticated;

-- ------------------------------------------------ keeping cleans in step

create function private.today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Australia/Sydney')::date $$;
revoke all on function private.today() from public;

create function private.keep_clean() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cancelled_at is not null or new.hidden then
    delete from public.cleans where booking_id = new.id;
    return null;
  end if;
  insert into public.cleans as c (workspace_id, property_id, booking_id, clean_date, done_at)
    values (new.workspace_id, new.property_id, new.id, new.checkout,
      case when new.checkout < private.today() then now() end)
    on conflict (booking_id) do update set
      -- a new date needs a new yes from the cleaner
      cleaner_id = case when c.clean_date = excluded.clean_date then c.cleaner_id end,
      clean_date = excluded.clean_date;
  return null;
end;
$$;
revoke all on function private.keep_clean() from public;
create trigger keep_clean after insert or update of checkout, cancelled_at, hidden on public.bookings
  for each row execute function private.keep_clean();

-- A changed calendar link starts fresh.
create function private.reset_feeds() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.feeds f where f.property_id = new.property_id and (
    (f.platform = 'airbnb' and new.ical_airbnb <> old.ical_airbnb) or
    (f.platform = 'booking' and new.ical_booking <> old.ical_booking) or
    (f.platform = 'stayz' and new.ical_stayz <> old.ical_stayz));
  return null;
end;
$$;
revoke all on function private.reset_feeds() from public;
create trigger reset_feeds after update of ical_airbnb, ical_booking, ical_stayz on public.property_private
  for each row execute function private.reset_feeds();

-- ------------------------------------------------------- calendar imports
-- The app fetches the calendars, holding a short-lived token that only opens one
-- workspace's calendar links and lets it save the stays found there. A token comes
-- from the hourly timer (0003) or from the signed-in host. The app holds no master key.

create table private.sync_tokens (
  hash bytea primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index on private.sync_tokens (workspace_id);
alter table private.sync_tokens enable row level security;
revoke all on private.sync_tokens from public, anon, authenticated;

create function private.new_sync_token(ws uuid) returns text
language plpgsql set search_path = '' as $$
declare token text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  delete from private.sync_tokens where expires_at < now();
  insert into private.sync_tokens (hash, workspace_id) values (sha256(convert_to(token, 'UTF8')), ws);
  return token;
end;
$$;

create function private.sync_begin() returns text
language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select id into ws from public.workspaces where owner_id = auth.uid();
  if ws is null then raise exception 'No workspace for this login'; end if;
  return private.new_sync_token(ws);
end;
$$;

create function private.sync_workspace(token text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare ws uuid;
begin
  select workspace_id into ws from private.sync_tokens
    where hash = sha256(convert_to(token, 'UTF8')) and expires_at > now();
  if ws is null then raise exception 'Unknown or expired token' using errcode = '28000'; end if;
  return ws;
end;
$$;

create function private.sync_feeds(token text) returns table (property_id uuid, platform text, url text)
language plpgsql stable security definer set search_path = '' as $$
declare ws uuid := private.sync_workspace(token);
begin
  -- Booking.com goes last: its calendar can't tell a guest from a blocked date,
  -- so it is compared with what the other calendars said.
  return query
    select v.property_id, f.platform, f.url
    from public.property_private v
    cross join lateral (values (1, 'airbnb', v.ical_airbnb), (2, 'stayz', v.ical_stayz), (3, 'booking', v.ical_booking))
      as f (n, platform, url)
    where v.workspace_id = ws and f.url <> ''
    order by v.property_id, f.n;
end;
$$;

-- events: [{ uid, ref, name, checkin, checkout, maybe }]
-- maybe = the calendar doesn't say whether it's a guest or just blocked out.
create function private.sync_apply(token text, prop uuid, plat text, events jsonb, problem text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := private.sync_workspace(token);
  first_time boolean;
  seen uuid[] := '{}';
  e record;
  b public.bookings;
begin
  if not exists (select 1 from public.properties where id = prop and workspace_id = ws) then
    raise exception 'Not a property in this workspace';
  end if;
  insert into public.feeds (property_id, platform, workspace_id) values (prop, plat, ws)
    on conflict do nothing;
  -- Two checks at once wait for each other here.
  select ok_at is null into first_time from public.feeds
    where property_id = prop and platform = plat for update;

  if problem <> '' then
    update public.feeds set checked_at = now(), error = left(problem, 300)
      where property_id = prop and platform = plat;
    return;
  end if;
  if jsonb_array_length(events) > 1000 then raise exception 'Too many events'; end if;

  for e in
    select x.uid, x.ref, x.name, x.checkin, x.checkout, x.maybe
    from jsonb_to_recordset(events) as x (uid text, ref text, name text, checkin date, checkout date, maybe boolean)
    order by x.checkin
  loop
    -- Same stay as last time? By reservation code, then calendar id, then dates.
    b := null;
    select * into b from public.bookings t
      where t.property_id = prop and t.source = plat and t.id <> all (seen) and (
        (e.ref <> '' and t.ref = e.ref)
        or (e.uid <> '' and t.uid = e.uid and (t.ref = '' or e.ref = '' or t.ref = e.ref))
        or (t.checkin = e.checkin and t.checkout = e.checkout and t.cancelled_at is null
            and (t.ref = '' or e.ref = '' or t.ref = e.ref)))
      order by (e.ref <> '' and t.ref = e.ref) desc, (e.uid <> '' and t.uid = e.uid) desc
      limit 1;

    if e.maybe then
      -- Every night is already taken by a stay we know about: it's that stay's
      -- block copied across, not another guest.
      if daterange(e.checkin, e.checkout) <@ (
        select range_agg(daterange(t.checkin, t.checkout)) from public.bookings t
        where t.property_id = prop and t.source <> plat and t.cancelled_at is null and not t.hidden) then
        if b.id is not null then delete from public.bookings where id = b.id; end if;
        continue;
      end if;
    elsif b.id is null then
      -- The host already typed this stay in: link it instead of doubling up.
      select * into b from public.bookings t
        where t.property_id = prop and t.source = 'manual' and t.cancelled_at is null
          and t.checkin = e.checkin and t.checkout = e.checkout limit 1;
    end if;

    if b.id is null then
      insert into public.bookings (workspace_id, property_id, source, uid, ref, guest_name, checkin, checkout, acked_at)
        values (ws, prop, plat, e.uid, e.ref, e.name, e.checkin, e.checkout,
          case when first_time or e.checkout < private.today() then now() end)
        returning * into b;
    else
      update public.bookings set source = plat, uid = e.uid,
          ref = case when e.ref <> '' then e.ref else ref end,
          guest_name = case when guest_name = '' then e.name else guest_name end,
          checkin = e.checkin, checkout = e.checkout, gone_at = null,
          acked_at = case when cancelled_at is null then acked_at end, cancelled_at = null
        where id = b.id;
    end if;
    seen := seen || b.id;
  end loop;

  -- No longer listed. Calendars drop past stays by themselves, so only future ones
  -- count, and only once a second check (the next hourly one) agrees.
  update public.bookings set
      cancelled_at = case when gone_at < now() - interval '50 minutes' then now() end,
      acked_at = case when gone_at < now() - interval '50 minutes' then null else acked_at end,
      gone_at = coalesce(gone_at, now())
    where property_id = prop and source = plat and cancelled_at is null
      and checkin > private.today() and id <> all (seen);

  update public.feeds set checked_at = now(), ok_at = now(), error = ''
    where property_id = prop and platform = plat;
end;
$$;

revoke all on function private.new_sync_token(uuid), private.sync_begin(), private.sync_workspace(text),
  private.sync_feeds(text), private.sync_apply(text, uuid, text, jsonb, text) from public;
grant usage on schema private to anon;
grant execute on function private.sync_begin() to authenticated;
grant execute on function private.sync_feeds(text), private.sync_apply(text, uuid, text, jsonb, text) to anon, authenticated;

-- The doors the app knocks on.
create function public.sync_begin() returns text
language sql security invoker set search_path = '' as $$ select private.sync_begin() $$;
create function public.sync_feeds(token text) returns table (property_id uuid, platform text, url text)
language sql stable security invoker set search_path = '' as $$ select * from private.sync_feeds(token) $$;
create function public.sync_apply(token text, prop uuid, plat text, events jsonb, problem text) returns void
language sql security invoker set search_path = '' as $$ select private.sync_apply(token, prop, plat, events, problem) $$;
revoke all on function public.sync_begin(), public.sync_feeds(text),
  public.sync_apply(text, uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.sync_begin() to authenticated;
grant execute on function public.sync_feeds(text), public.sync_apply(text, uuid, text, jsonb, text) to anon, authenticated;

commit;
