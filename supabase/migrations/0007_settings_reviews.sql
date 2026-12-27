-- Host Tracker: settings for each host (country, currency, time zone, tax), the
-- cleaner's one-minute guest check, and the reviews drafted from it.

begin;

-- -------------------------------------------------------------- settings

create function private.valid_zone(zone text) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  if zone !~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+)+$' then return false; end if;
  perform now() at time zone zone;
  return true;
exception when others then return false;
end;
$$;
revoke all on function private.valid_zone(text) from public;
grant execute on function private.valid_zone(text) to authenticated;

alter table public.workspaces
  add column country text not null default 'AU' check (country ~ '^[A-Z]{2}$'),
  add column currency text not null default 'AUD' check (currency ~ '^[A-Z]{3}$'),
  add column time_zone text not null default 'Australia/Sydney' check (private.valid_zone(time_zone)),
  add column tax_name text not null default 'GST' check (length(tax_name) <= 20),
  add column tax_rate numeric(5,2) check (tax_rate between 0 and 50); -- blank = not charging it

-- "Today" is now the host's own today, not Sydney's.
create function private.today(ws uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone w.time_zone)::date from public.workspaces w where w.id = ws;
$$;
revoke all on function private.today(uuid) from public;

-- These keep their exact wording from earlier steps; only whose "today" changes.
do $do$
declare
  f record;
  body text;
begin
  for f in select * from (values
    ('private.keep_clean()', 'new.workspace_id'),
    ('private.hand_back_cleans()', 'old.workspace_id'),
    ('private.sync_apply(text, uuid, text, jsonb, text)', 'ws'),
    ('private.set_availability(uuid, boolean)', 'c.workspace_id'),
    ('private.can_close(uuid)', 'workspace_id'),
    ('private.cleaner_home()', 'c.workspace_id'),
    ('private.job_sheet(uuid)', 'c.workspace_id')) as x (fn, ws)
  loop
    body := pg_get_functiondef(f.fn::regprocedure);
    if position('private.today()' in body) = 0 then raise exception 'Nothing to change in %', f.fn; end if;
    execute replace(body, 'private.today()', format('private.today(%s)', f.ws));
  end loop;
end;
$do$;
drop function private.today();

-- As in 0006, plus the host's date and time zone.
create or replace function private.job(c public.cleans, k public.cleaners) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'property', p.name, 'town', p.town, 'date', c.clean_date,
    'checkin', p.checkin_time, 'checkout', p.checkout_time, 'hours', p.clean_hours,
    'guests', b.guests, 'dog', b.dog,
    'same', coalesce(n.checkin = c.clean_date, false), 'next_guests', n.guests, 'next_dog', coalesce(n.dog, false),
    'mine', c.cleaner_id is not distinct from k.id,
    'closed', exists (select 1 from public.closeouts o where o.clean_id = c.id),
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
$$;

-- As in 0002, plus the time zone, so calendar times land on the right day.
drop function public.sync_feeds(text);
drop function private.sync_feeds(text);
create function private.sync_feeds(token text) returns table (property_id uuid, platform text, url text, zone text)
language plpgsql stable security definer set search_path = '' as $$
declare ws uuid := private.sync_workspace(token);
begin
  return query
    select v.property_id, f.platform, f.url, w.time_zone
    from public.property_private v
    join public.workspaces w on w.id = v.workspace_id
    cross join lateral (values (1, 'airbnb', v.ical_airbnb), (2, 'stayz', v.ical_stayz), (3, 'booking', v.ical_booking))
      as f (n, platform, url)
    where v.workspace_id = ws and f.url <> ''
    order by v.property_id, f.n;
end;
$$;
revoke all on function private.sync_feeds(text) from public;
grant execute on function private.sync_feeds(text) to anon, authenticated;
create function public.sync_feeds(token text) returns table (property_id uuid, platform text, url text, zone text)
language sql stable security invoker set search_path = '' as $$ select * from private.sync_feeds(token) $$;
revoke all on function public.sync_feeds(text) from public, anon, authenticated;
grant execute on function public.sync_feeds(text) to anon, authenticated;

-- ----------------------------------------------------- the guest check
-- How the cleaner found the place. Only the host sees the answers.

create function private.valid_check(condition text, ticks text[]) returns boolean
language sql immutable set search_path = '' as $$
  select condition in ('', 'spotless', 'tidy', 'messy', 'very_messy')
    and ticks <@ array['dishes', 'rubbish', 'beds', 'extra_rubbish', 'stains', 'smoke', 'party', 'pet_mess', 'missing'];
$$;
revoke all on function private.valid_check(text, text[]) from public;
grant execute on function private.valid_check(text, text[]) to authenticated;

alter table public.closeouts
  add column guest_condition text not null default '',
  add column guest_ticks text[] not null default '{}',
  add column guest_note text not null default '' check (length(guest_note) <= 300),
  add check (private.valid_check(guest_condition, guest_ticks));

-- Same as 0006 with three more answers. They're optional, so an app page opened
-- before this update can still close out.
drop function public.close_job(uuid, text[], boolean, text, text, text[]);
drop function private.close_job(uuid, text[], boolean, text, text, text[]);
create function private.close_job(clean uuid, restock text[], damage boolean, damage_text text, notes text, photos text[],
  guest_condition text, guest_ticks text[], guest_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  c public.cleans;
  items text[];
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

  insert into public.closeouts (clean_id, workspace_id, property_id, cleaner_name, clean_date, restock, damage, damage_text, notes, photos,
      guest_condition, guest_ticks, guest_note)
    select c.id, c.workspace_id, c.property_id, k.name, c.clean_date, items, damage,
      case when damage then btrim(damage_text) else '' end, btrim(notes), photos,
      guest_condition, array(select distinct t from unnest(guest_ticks) t), btrim(guest_note)
    from public.cleaners k where k.id = c.cleaner_id;
  update public.cleans set done_at = coalesce(done_at, now()) where id = c.id;

  update public.stock_items s set have = least(s.have, s.low)
    where s.property_id = c.property_id and lower(btrim(s.name)) in (select lower(i) from unnest(items) i);
  insert into public.stock_items (workspace_id, property_id, name, low, have)
    select c.workspace_id, c.property_id, i.name, 1, 1 from unnest(items) as i (name)
    where not exists (select 1 from public.stock_items s where s.property_id = c.property_id and lower(btrim(s.name)) = lower(i.name));
  return true;
end;
$$;
revoke all on function private.close_job(uuid, text[], boolean, text, text, text[], text, text[], text) from public;
grant execute on function private.close_job(uuid, text[], boolean, text, text, text[], text, text[], text) to authenticated;
create function public.close_job(clean uuid, restock text[], damage boolean, damage_text text, notes text, photos text[],
  guest_condition text default '', guest_ticks text[] default '{}', guest_note text default '') returns boolean
language sql security invoker set search_path = '' as $$
  select private.close_job(clean, restock, damage, damage_text, notes, photos, guest_condition, guest_ticks, guest_note) $$;
revoke all on function public.close_job(uuid, text[], boolean, text, text, text[], text, text[], text) from public, anon, authenticated;
grant execute on function public.close_job(uuid, text[], boolean, text, text, text[], text, text[], text) to authenticated;

-- ------------------------------------------------------------- reviews

create table public.guest_reviews (
  booking_id uuid primary key,
  workspace_id uuid not null,
  guest_condition text not null default '',
  guest_ticks text[] not null default '{}',
  communication text not null default '' check (communication in ('', 'great', 'fine', 'hard')),
  body text not null default '' check (length(body) <= 1000),
  done_at timestamptz, -- posted, or the host chose not to
  updated_at timestamptz not null default now(),
  check (private.valid_check(guest_condition, guest_ticks)),
  foreign key (workspace_id, booking_id) references public.bookings (workspace_id, id) on delete cascade
);
create index on public.guest_reviews (workspace_id, booking_id);
alter table public.guest_reviews enable row level security;
create policy "owner only" on public.guest_reviews for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
revoke all on public.guest_reviews from anon, authenticated;
grant select, insert, update, delete on public.guest_reviews to authenticated;

commit;
