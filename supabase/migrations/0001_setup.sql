-- Host Tracker, step 1: private workspaces, properties, bins, cleaners.
-- Safe by default: every table has row-level security, and only the owner of a
-- workspace can read or change anything in it. Cleaner access is added in step 3.

begin;

-- ---------------------------------------------------------------- tables

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references auth.users (id) on delete cascade,
  cleaner_warning_days int not null default 14 check (cleaner_warning_days between 1 and 90),
  self_clean boolean not null default true,
  cleaner_rate numeric(8,2) check (cleaner_rate >= 0),
  laundry_used boolean not null default false,
  laundry_name text not null default '' check (length(laundry_name) <= 120),
  laundry_contact text not null default '' check (length(laundry_contact) <= 200),
  laundry_bag_cost numeric(8,2) check (laundry_bag_cost >= 0),
  mortgage_amount numeric(10,2) check (mortgage_amount >= 0),
  mortgage_due_day int check (mortgage_due_day between 1 and 31),
  setup_done_at timestamptz,
  created_at timestamptz not null default now()
);

-- Things a cleaner may eventually see about a property they clean.
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position int not null default 0,
  name text not null check (length(btrim(name)) between 1 and 80),
  town text not null default '' check (length(town) <= 80),
  bedrooms int check (bedrooms between 0 and 99),
  sleeps int check (sleeps between 0 and 99),
  pets_allowed boolean not null default false,
  checkin_time time not null default '15:00',
  checkout_time time not null default '10:00',
  clean_hours numeric(3,1) not null default 3 check (clean_hours between 0.5 and 24),
  photo_path text check (photo_path is null or photo_path like workspace_id::text || '/%'),
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);

-- Things only the owner sees (money, listing and calendar links), plus the way
-- in, which cleaners will only be given on the day of their clean. Kept in its
-- own table because row-level security protects rows, not columns.
create table public.property_private (
  property_id uuid primary key,
  workspace_id uuid not null,
  clean_fee numeric(8,2) check (clean_fee >= 0),
  entry_notes text not null default '' check (length(entry_notes) <= 1000),
  link_airbnb text not null default '' check (link_airbnb = '' or link_airbnb ~* '^https?://'),
  link_booking text not null default '' check (link_booking = '' or link_booking ~* '^https?://'),
  link_stayz text not null default '' check (link_stayz = '' or link_stayz ~* '^https?://'),
  link_other text not null default '' check (link_other = '' or link_other ~* '^https?://'),
  ical_airbnb text not null default '' check (ical_airbnb = '' or ical_airbnb ~* '^https://'),
  ical_booking text not null default '' check (ical_booking = '' or ical_booking ~* '^https://'),
  ical_stayz text not null default '' check (ical_stayz = '' or ical_stayz ~* '^https://'),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);

create table public.property_bins (
  property_id uuid primary key,
  workspace_id uuid not null,
  council text not null default '' check (length(council) <= 120),
  collection_day int not null default 4 check (collection_day between 0 and 6), -- 0 = Sunday
  weekly text[] not null default '{general}' check (weekly <@ array['general','recycle','green']),
  alternating text[] not null default '{recycle,green}' check (alternating <@ array['general','recycle','green']),
  alternate_first text not null default '' check (alternate_first in ('', 'general', 'recycle', 'green')),
  alternate_week_of date,
  calendar_link text not null default '' check (calendar_link = '' or calendar_link ~* '^https?://'),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);

create table public.cleaners (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position int not null default 0,
  name text not null check (length(btrim(name)) between 1 and 80),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  user_id uuid references auth.users (id) on delete set null, -- filled in when they accept (step 3)
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  constraint cleaners_one_per_email unique (workspace_id, email) deferrable initially deferred
);

-- The paired keys mean a cleaner can never be linked to another host's property.
create table public.cleaner_properties (
  workspace_id uuid not null,
  cleaner_id uuid not null,
  property_id uuid not null,
  primary key (cleaner_id, property_id),
  foreign key (workspace_id, cleaner_id) references public.cleaners (workspace_id, id) on delete cascade,
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);

create index on public.property_private (workspace_id, property_id);
create index on public.property_bins (workspace_id, property_id);
create index on public.cleaner_properties (workspace_id, cleaner_id);
create index on public.cleaner_properties (workspace_id, property_id);
create index on public.cleaners (user_id);

-- ------------------------------------------------------ row-level security

create schema if not exists private;
grant usage on schema private to authenticated;

create function private.owns_workspace(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = ws and w.owner_id = (select auth.uid())
  );
$$;
revoke all on function private.owns_workspace(uuid) from public;
grant execute on function private.owns_workspace(uuid) to authenticated;

alter table public.workspaces enable row level security;
alter table public.properties enable row level security;
alter table public.property_private enable row level security;
alter table public.property_bins enable row level security;
alter table public.cleaners enable row level security;
alter table public.cleaner_properties enable row level security;

create policy "owner reads" on public.workspaces for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "owner creates" on public.workspaces for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "owner updates" on public.workspaces for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy "owner only" on public.properties for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
create policy "owner only" on public.property_private for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
create policy "owner only" on public.property_bins for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
create policy "owner only" on public.cleaners for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
create policy "owner only" on public.cleaner_properties for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));

-- Signed-out visitors get nothing at all. Signed-in people get table access,
-- which the policies above then narrow to their own workspace.
revoke all on public.workspaces, public.properties, public.property_private,
  public.property_bins, public.cleaners, public.cleaner_properties from anon, authenticated;
grant select, insert, update on public.workspaces to authenticated;
grant select, insert, update, delete on public.properties, public.property_private,
  public.property_bins, public.cleaner_properties to authenticated;
-- user_id is left out: only accepting an invite may link a login to a cleaner.
grant select, delete on public.cleaners to authenticated;
grant insert (id, workspace_id, position, name, email) on public.cleaners to authenticated;
grant update (position, name, email) on public.cleaners to authenticated;

-- ------------------------------------------------------------- save setup
-- Saves every setup page in one go: either all of it is stored or none of it.
-- Runs as the signed-in person, so row-level security still applies.

create function public.save_setup(payload jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  ws uuid;
  p jsonb;
  c jsonb;
  n int := 0;
  pid uuid;
  cid uuid;
begin
  select id into ws from public.workspaces where owner_id = auth.uid();
  if ws is null then raise exception 'No workspace for this login'; end if;
  if jsonb_array_length(payload->'properties') not between 1 and 50 then
    raise exception 'Add at least one property';
  end if;
  if jsonb_array_length(payload->'cleaners') > 50 then raise exception 'Too many cleaners'; end if;

  update public.workspaces set
    cleaner_warning_days = (payload->>'cleaner_warning_days')::int,
    self_clean = (payload->>'self_clean')::boolean,
    cleaner_rate = (payload->>'cleaner_rate')::numeric,
    laundry_used = (payload->>'laundry_used')::boolean,
    laundry_name = payload->>'laundry_name',
    laundry_contact = payload->>'laundry_contact',
    laundry_bag_cost = (payload->>'laundry_bag_cost')::numeric,
    mortgage_amount = (payload->>'mortgage_amount')::numeric,
    mortgage_due_day = (payload->>'mortgage_due_day')::int,
    setup_done_at = coalesce(setup_done_at, now())
  where id = ws;

  delete from public.properties where workspace_id = ws
    and id not in (select (x->>'id')::uuid from jsonb_array_elements(payload->'properties') x);
  delete from public.cleaners where workspace_id = ws
    and id not in (select (x->>'id')::uuid from jsonb_array_elements(payload->'cleaners') x);

  for p in select * from jsonb_array_elements(payload->'properties') loop
    pid := (p->>'id')::uuid;
    insert into public.properties as t (id, workspace_id, position, name, town, bedrooms, sleeps,
        pets_allowed, checkin_time, checkout_time, clean_hours, photo_path)
      values (pid, ws, n, btrim(p->>'name'), p->>'town', (p->>'bedrooms')::int, (p->>'sleeps')::int,
        (p->>'pets_allowed')::boolean, (p->>'checkin_time')::time, (p->>'checkout_time')::time,
        (p->>'clean_hours')::numeric, p->>'photo_path')
      on conflict (id) do update set position = excluded.position, name = excluded.name,
        town = excluded.town, bedrooms = excluded.bedrooms, sleeps = excluded.sleeps,
        pets_allowed = excluded.pets_allowed, checkin_time = excluded.checkin_time,
        checkout_time = excluded.checkout_time, clean_hours = excluded.clean_hours,
        photo_path = excluded.photo_path;

    insert into public.property_private (property_id, workspace_id, clean_fee, entry_notes,
        link_airbnb, link_booking, link_stayz, link_other, ical_airbnb, ical_booking, ical_stayz)
      values (pid, ws, (p->>'clean_fee')::numeric, p->>'entry_notes',
        p->>'link_airbnb', p->>'link_booking', p->>'link_stayz', p->>'link_other',
        p->>'ical_airbnb', p->>'ical_booking', p->>'ical_stayz')
      on conflict (property_id) do update set clean_fee = excluded.clean_fee,
        entry_notes = excluded.entry_notes, link_airbnb = excluded.link_airbnb,
        link_booking = excluded.link_booking, link_stayz = excluded.link_stayz,
        link_other = excluded.link_other, ical_airbnb = excluded.ical_airbnb,
        ical_booking = excluded.ical_booking, ical_stayz = excluded.ical_stayz;

    insert into public.property_bins (property_id, workspace_id, council, collection_day, weekly,
        alternating, alternate_first, alternate_week_of, calendar_link)
      values (pid, ws, p->>'council', (p->>'collection_day')::int,
        array(select jsonb_array_elements_text(p->'weekly')),
        array(select jsonb_array_elements_text(p->'alternating')),
        p->>'alternate_first', (p->>'alternate_week_of')::date, p->>'calendar_link')
      on conflict (property_id) do update set council = excluded.council,
        collection_day = excluded.collection_day, weekly = excluded.weekly,
        alternating = excluded.alternating, alternate_first = excluded.alternate_first,
        alternate_week_of = excluded.alternate_week_of, calendar_link = excluded.calendar_link;
    n := n + 1;
  end loop;

  delete from public.cleaner_properties where workspace_id = ws;
  n := 0;
  for c in select * from jsonb_array_elements(payload->'cleaners') loop
    cid := (c->>'id')::uuid;
    insert into public.cleaners (id, workspace_id, position, name, email)
      values (cid, ws, n, btrim(c->>'name'), lower(btrim(c->>'email')))
      on conflict (id) do update set position = excluded.position, name = excluded.name, email = excluded.email;
    insert into public.cleaner_properties (workspace_id, cleaner_id, property_id)
      select distinct ws, cid, x::uuid from jsonb_array_elements_text(c->'property_ids') x;
    n := n + 1;
  end loop;
end;
$$;
revoke all on function public.save_setup(jsonb) from public, anon;
grant execute on function public.save_setup(jsonb) to authenticated;

-- ---------------------------------------------------------- photo storage
-- Private bucket. Each photo sits in a folder named after the workspace.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('property-photos', 'property-photos', false, 5242880, array['image/jpeg']);

create policy "owner reads property photos" on storage.objects for select to authenticated
  using (bucket_id = 'property-photos' and exists (
    select 1 from public.workspaces w
    where w.owner_id = (select auth.uid()) and w.id::text = (storage.foldername(name))[1]));
create policy "owner adds property photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'property-photos' and exists (
    select 1 from public.workspaces w
    where w.owner_id = (select auth.uid()) and w.id::text = (storage.foldername(name))[1]));
create policy "owner deletes property photos" on storage.objects for delete to authenticated
  using (bucket_id = 'property-photos' and exists (
    select 1 from public.workspaces w
    where w.owner_id = (select auth.uid()) and w.id::text = (storage.foldername(name))[1]));

commit;
