-- Host Tracker, step 3: cleaner invites, job board, checklists.
-- Every table stays owner-only. A cleaner's login can't read any table at all: it
-- goes through the functions below, which hand over only what a cleaner may see
-- (never guest names, booking dates, prices or notes), and only for properties
-- the host has given them.

begin;

-- ---------------------------------------------------------------- tables

-- What cleaners see the host called.
alter table public.workspaces add column host_name text not null default '' check (length(host_name) <= 80);

alter table public.cleans add constraint cleans_workspace_id_id_key unique (workspace_id, id);

create table public.clean_availability (
  workspace_id uuid not null,
  clean_id uuid not null,
  cleaner_id uuid not null,
  free boolean not null,
  primary key (clean_id, cleaner_id),
  foreign key (workspace_id, clean_id) references public.cleans (workspace_id, id) on delete cascade,
  foreign key (workspace_id, cleaner_id) references public.cleaners (workspace_id, id) on delete cascade
);
create index on public.clean_availability (workspace_id, clean_id);
create index on public.clean_availability (workspace_id, cleaner_id);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  kind text not null check (kind in ('quick', 'deep')),
  section text not null check (length(btrim(section)) between 1 and 60),
  body text not null check (length(btrim(body)) between 1 and 200),
  position int not null default 1000,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.checklist_items (workspace_id, property_id);

-- Ticks belong to one clean, so every clean starts with a fresh list.
create table public.clean_ticks (
  workspace_id uuid not null,
  clean_id uuid not null,
  item_id uuid not null,
  primary key (clean_id, item_id),
  foreign key (workspace_id, clean_id) references public.cleans (workspace_id, id) on delete cascade,
  foreign key (workspace_id, item_id) references public.checklist_items (workspace_id, id) on delete cascade
);
create index on public.clean_ticks (workspace_id, clean_id);
create index on public.clean_ticks (workspace_id, item_id);

do $$
declare t text;
begin
  foreach t in array array['clean_availability', 'checklist_items', 'clean_ticks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select on public.clean_availability, public.clean_ticks to authenticated;
grant select, insert, update, delete on public.checklist_items to authenticated;

-- ------------------------------------------------------- keeping it right

-- A new email address is a new person: they need to accept for themselves.
create function private.unlink_cleaner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.email <> old.email then new.user_id := null; end if;
  return new;
end;
$$;
create trigger unlink_cleaner before update of email on public.cleaners
  for each row execute function private.unlink_cleaner();

-- A new date needs a new answer.
create function private.forget_availability() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.clean_availability where clean_id = new.id;
  return null;
end;
$$;
create trigger forget_availability after update of clean_date on public.cleans
  for each row when (new.clean_date <> old.clean_date) execute function private.forget_availability();

-- Taken off a property: hand back its coming cleans, so the host sees they need
-- someone. Waits for the end of the save, because saving setup rewrites every pair.
create function private.hand_back_cleans() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cleaner_properties
      where cleaner_id = old.cleaner_id and property_id = old.property_id) then
    update public.cleans set cleaner_id = null
      where property_id = old.property_id and cleaner_id = old.cleaner_id
        and done_at is null and clean_date >= private.today();
  end if;
  return null;
end;
$$;
create constraint trigger hand_back_cleans after delete on public.cleaner_properties
  deferrable initially deferred for each row execute function private.hand_back_cleans();

-- Every property starts with the standard lists, which the host can change.
create function private.start_checklists() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.checklist_items (workspace_id, property_id, kind, section, body, position)
  select new.workspace_id, new.id, l.kind, l.section, b.body, (l.n * 100 + b.n)::int
  from (values
    (1, 'quick', 'Beds and linen', array['Strip and remake all beds', 'Fresh towels and bath mats in each bathroom',
      'Bag up used sheets, towels and mats', 'Clean the dryer filter']),
    (2, 'quick', 'Kitchen', array['Unstack the dishwasher and put everything away', 'Check the fridge: remove leftovers, wipe spills',
      'Check the freezer: remove leftovers', 'Wipe benches, stovetop and sink', 'Empty kitchen bins and recycling',
      'Restock tea, coffee, dishwashing liquid and tablets']),
    (3, 'quick', 'Bathrooms', array['Clean toilets, showers, basins and mirrors', 'Restock toilet paper, soap and shampoo', 'Empty bathroom bins']),
    (4, 'quick', 'Bedrooms and living', array['Check for left-behind items: bedside tables, drawers, wardrobes, under beds',
      'Tidy living area: cushions, throws, remotes', 'Vacuum all floors and rugs', 'Mop hard floors']),
    (5, 'quick', 'Outside and lock-up', array['Check outdoor furniture and BBQ', 'Take bins out if it''s bin night',
      'Lights, fans and aircon off', 'Lock up and reset the key']),
    (6, 'deep', 'Linen', array['Wash mattress protectors and pillow protectors', 'Wash quilts, throws and cushion covers', 'Rotate pillows']),
    (7, 'deep', 'Kitchen', array['Clean inside the fridge and freezer', 'Clean the oven, microwave and rangehood filter',
      'Wipe inside cupboards and drawers', 'Clean the dishwasher filter', 'Descale the kettle and clean the coffee machine']),
    (8, 'deep', 'Laundry', array['Clean the washing machine (filter and seal)', 'Clean behind and under the dryer']),
    (9, 'deep', 'Bathrooms', array['Scrub grout and shower screens', 'Clean exhaust fans']),
    (10, 'deep', 'Whole house', array['Dust ceiling fans, lights, blinds and skirting boards', 'Wipe door handles and light switches',
      'Clean windows and sliding door tracks', 'Vacuum couches and under beds', 'Spot clean carpets and rugs', 'Check smoke alarms'])
  ) as l (n, kind, section, bodies)
  cross join lateral unnest(l.bodies) with ordinality as b (body, n);
  return null;
end;
$$;
create trigger start_checklists after insert on public.properties
  for each row execute function private.start_checklists();

-- Properties made before today get theirs now, by the same route.
create trigger start_checklists_once after update on public.properties
  for each row execute function private.start_checklists();
update public.properties set position = position;
drop trigger start_checklists_once on public.properties;

-- ------------------------------------------------------ the cleaner's side

-- Only an address they've proved is theirs counts.
create function private.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null;
$$;

create function private.is_cleaner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cleaners
    where user_id = auth.uid() or (user_id is null and email = private.my_email()));
$$;

create function private.accept_invite(invite uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.cleaners set user_id = auth.uid()
    where id = invite and user_id is null and email = private.my_email();
  return found;
end;
$$;

-- One clean as a cleaner sees it.
create function private.job(c public.cleans, k public.cleaners) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'property', p.name, 'town', p.town, 'date', c.clean_date,
    'checkin', p.checkin_time, 'checkout', p.checkout_time, 'hours', p.clean_hours,
    'guests', b.guests, 'dog', b.dog,
    'same', coalesce(n.checkin = c.clean_date, false), 'next_guests', n.guests, 'next_dog', coalesce(n.dog, false),
    'mine', c.cleaner_id is not distinct from k.id, 'done', c.done_at is not null,
    'free', (select a.free from public.clean_availability a where a.clean_id = c.id and a.cleaner_id = k.id),
    'host', (select w.host_name from public.workspaces w where w.id = c.workspace_id))
  from public.properties p
  join public.bookings b on b.id = c.booking_id
  left join lateral (
    select x.checkin, x.guests, x.dog from public.bookings x
    where x.property_id = c.property_id and x.id <> c.booking_id and x.checkin >= c.clean_date
      and x.cancelled_at is null and not x.hidden
    order by x.checkin limit 1) n on true
  where p.id = c.property_id;
$$;

-- Their own jobs, plus unclaimed ones in the next 3 weeks at properties they clean.
create function private.cleaner_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'names', (select coalesce(jsonb_agg(distinct k.name), '[]') from public.cleaners k where k.user_id = auth.uid()),
    'invites', (
      select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'host', w.host_name,
        'properties', (select coalesce(jsonb_agg(p.name order by p.position), '[]') from public.cleaner_properties cp
          join public.properties p on p.id = cp.property_id where cp.cleaner_id = k.id)) order by k.created_at), '[]')
      from public.cleaners k join public.workspaces w on w.id = k.workspace_id
      where k.user_id is null and k.email = private.my_email()),
    'jobs', (
      select coalesce(jsonb_agg(private.job(c, k) order by c.clean_date, c.id), '[]')
      from public.cleaners k
      join public.cleaner_properties cp on cp.cleaner_id = k.id
      join public.cleans c on c.property_id = cp.property_id
      where k.user_id = auth.uid() and (
        (c.cleaner_id = k.id and c.clean_date >= private.today() - case when c.done_at is null then 7 else 0 end)
        or (c.cleaner_id is null and not c.host_cleans and c.done_at is null
          and c.clean_date >= private.today() and c.clean_date < private.today() + 21))));
$$;

create function private.set_availability(clean uuid, is_free boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  who uuid;
begin
  select c.workspace_id, k.id into ws, who
    from public.cleans c
    join public.cleaner_properties cp on cp.property_id = c.property_id
    join public.cleaners k on k.id = cp.cleaner_id
    where c.id = clean and k.user_id = auth.uid() and c.cleaner_id is null and not c.host_cleans
      and c.done_at is null and c.clean_date >= private.today();
  if who is null then return false; end if;
  if is_free is null then
    delete from public.clean_availability where clean_id = clean and cleaner_id = who;
  else
    insert into public.clean_availability (workspace_id, clean_id, cleaner_id, free) values (ws, clean, who, is_free)
      on conflict (clean_id, cleaner_id) do update set free = excluded.free;
  end if;
  return true;
end;
$$;

-- Is this clean booked to the person asking, at a property they still clean?
create function private.my_job(clean uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cleans c
    join public.cleaners k on k.id = c.cleaner_id
    join public.cleaner_properties cp on cp.cleaner_id = k.id and cp.property_id = c.property_id
    where c.id = clean and k.user_id = auth.uid());
$$;

-- The page for one booked job. How to get in is only included on the day.
create function private.job_sheet(clean uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.job(c, k) || jsonb_build_object(
    'entry', case when c.clean_date = private.today() then v.entry_notes end,
    'bins', jsonb_build_object('day', n.collection_day, 'weekly', n.weekly, 'alt', n.alternating,
      'altFirst', n.alternate_first, 'altDate', coalesce(n.alternate_week_of::text, '')),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'section', i.section, 'body', i.body)
        order by i.position, i.created_at), '[]') from public.checklist_items i where i.property_id = c.property_id),
    'ticks', (select coalesce(jsonb_agg(t.item_id), '[]') from public.clean_ticks t where t.clean_id = c.id))
  from public.cleans c
  join public.cleaners k on k.id = c.cleaner_id
  left join public.property_private v on v.property_id = c.property_id
  left join public.property_bins n on n.property_id = c.property_id
  where c.id = clean and private.my_job(clean);
$$;

create function private.finish_job(clean uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.my_job(clean) then return false; end if;
  update public.cleans set done_at = coalesce(done_at, now()) where id = clean and clean_date <= private.today();
  return found;
end;
$$;

-- Ticking is for whoever has the clean, and the host. No item = untick that whole list.
create function private.tick(clean uuid, item uuid, list text, done boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c public.cleans;
begin
  select * into c from public.cleans where id = clean;
  if c.id is null or not (private.owns_workspace(c.workspace_id) or private.my_job(clean)) then return false; end if;
  if item is null then
    delete from public.clean_ticks t using public.checklist_items i
      where t.clean_id = clean and i.id = t.item_id and i.kind = list;
    return true;
  end if;
  if not exists (select 1 from public.checklist_items where id = item and property_id = c.property_id) then return false; end if;
  if done then
    insert into public.clean_ticks (workspace_id, clean_id, item_id) values (c.workspace_id, clean, item) on conflict do nothing;
  else
    delete from public.clean_ticks where clean_id = clean and item_id = item;
  end if;
  return true;
end;
$$;

revoke all on function private.unlink_cleaner(), private.forget_availability(), private.hand_back_cleans(),
  private.start_checklists(), private.my_email(), private.is_cleaner(), private.accept_invite(uuid),
  private.job(public.cleans, public.cleaners), private.cleaner_home(), private.set_availability(uuid, boolean),
  private.my_job(uuid), private.job_sheet(uuid), private.finish_job(uuid), private.tick(uuid, uuid, text, boolean) from public;
grant execute on function private.is_cleaner(), private.accept_invite(uuid), private.cleaner_home(),
  private.set_availability(uuid, boolean), private.job_sheet(uuid), private.finish_job(uuid),
  private.tick(uuid, uuid, text, boolean) to authenticated;

-- The doors the app knocks on. Signed-in people only.
create function public.is_cleaner() returns boolean
language sql stable security invoker set search_path = '' as $$ select private.is_cleaner() $$;
create function public.accept_invite(invite uuid) returns boolean
language sql security invoker set search_path = '' as $$ select private.accept_invite(invite) $$;
create function public.cleaner_home() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.cleaner_home() $$;
create function public.set_availability(clean uuid, is_free boolean) returns boolean
language sql security invoker set search_path = '' as $$ select private.set_availability(clean, is_free) $$;
create function public.job_sheet(clean uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.job_sheet(clean) $$;
create function public.finish_job(clean uuid) returns boolean
language sql security invoker set search_path = '' as $$ select private.finish_job(clean) $$;
create function public.tick(clean uuid, item uuid, list text, done boolean) returns boolean
language sql security invoker set search_path = '' as $$ select private.tick(clean, item, list, done) $$;
revoke all on function public.is_cleaner(), public.accept_invite(uuid), public.cleaner_home(),
  public.set_availability(uuid, boolean), public.job_sheet(uuid), public.finish_job(uuid),
  public.tick(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.is_cleaner(), public.accept_invite(uuid), public.cleaner_home(),
  public.set_availability(uuid, boolean), public.job_sheet(uuid), public.finish_job(uuid),
  public.tick(uuid, uuid, text, boolean) to authenticated;

commit;
