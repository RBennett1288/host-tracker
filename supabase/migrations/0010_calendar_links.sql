-- Host Tracker: calendar links going out. Each home gets a private link per booking
-- site, so a stay from one place blocks those dates on the others.

begin;

create table public.calendar_links (
  property_id uuid not null,
  platform text not null check (platform in ('airbnb', 'booking', 'stayz', 'other')),
  workspace_id uuid not null,
  -- Whoever has the key can read the dates (and nothing else), so it's long and random.
  key text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  read_at timestamptz, -- when a site last fetched it
  primary key (property_id, platform),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.calendar_links (workspace_id, property_id);

alter table public.calendar_links enable row level security;
create policy "owner only" on public.calendar_links for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
revoke all on public.calendar_links from anon, authenticated;
grant select, delete on public.calendar_links to authenticated;
-- The key always comes from the database, never from the app.
grant insert (workspace_id, property_id, platform) on public.calendar_links to authenticated;

create function private.start_calendar_links() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.calendar_links (workspace_id, property_id, platform)
    select new.workspace_id, new.id, p from unnest(array['airbnb', 'booking', 'stayz', 'other']) p;
  return null;
end;
$$;
create trigger start_calendar_links after insert on public.properties
  for each row execute function private.start_calendar_links();
insert into public.calendar_links (workspace_id, property_id, platform)
  select w.workspace_id, w.id, p from public.properties w, unnest(array['airbnb', 'booking', 'stayz', 'other']) p;

-- The taken dates for one link: no names, no prices, no home. Null when the key is unknown.
-- A site never gets its own stays back, or a cancelled one would stay blocked there.
create function private.calendar_feed(link_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.calendar_links;
begin
  select * into l from public.calendar_links where key = link_key;
  if l.key is null then return null; end if;
  update public.calendar_links set read_at = now()
    where key = link_key and (read_at is null or read_at < now() - interval '1 minute');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', b.id, 'checkin', b.checkin, 'checkout', b.checkout) order by b.checkin, b.id)
    from public.bookings b
    where b.workspace_id = l.workspace_id and b.property_id = l.property_id and b.source <> l.platform
      and b.cancelled_at is null and not b.hidden and b.checkout > private.today(l.workspace_id)), '[]'::jsonb);
end;
$$;
create function public.calendar_feed(link_key text) returns jsonb
language sql security invoker set search_path = '' as $$ select private.calendar_feed(link_key) $$;
revoke all on function private.start_calendar_links(), private.calendar_feed(text) from public;
revoke all on function public.calendar_feed(text) from public, anon, authenticated;
grant execute on function private.calendar_feed(text), public.calendar_feed(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
