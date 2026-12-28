-- Host Tracker: a guest guide for each home. One private link the host sends to guests.
-- It fills itself in from what's already saved, plus whatever sections the host adds.

begin;

alter table public.workspaces add column guest_phone text not null default '' check (length(guest_phone) <= 30);
grant update (guest_phone) on public.workspaces to authenticated;

create table public.guest_guides (
  property_id uuid primary key,
  workspace_id uuid not null,
  -- Whoever has the key can read the guide, so it's long and random and the database makes it.
  key text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  live boolean not null default false,
  welcome text not null default '' check (length(welcome) <= 600),
  -- The parts that fill themselves in and are switched off. Door codes stay off until the host says so.
  off text[] not null default '{entry}' check (off <@ array['arrive', 'entry', 'parking', 'wifi', 'know', 'bins', 'pets', 'help']),
  asks text not null default E'Could you put the bins out for us?\nSomething isn''t working' check (length(asks) <= 1000), -- ready-written requests, one a line
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.guest_guides (workspace_id, property_id);

create table public.guide_sections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  position int not null default 1000,
  title text not null check (length(btrim(title)) between 1 and 60),
  body text not null default '' check (length(body) <= 3000),
  photo_path text check (photo_path is null or photo_path like workspace_id::text || '/guide/%'),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.guide_sections (workspace_id, property_id);

alter table public.guest_guides enable row level security;
alter table public.guide_sections enable row level security;
create policy "owner only" on public.guest_guides for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
create policy "owner only" on public.guide_sections for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
revoke all on public.guest_guides, public.guide_sections from anon, authenticated;
grant select, update (live, welcome, off, asks) on public.guest_guides to authenticated;
grant select, insert, update, delete on public.guide_sections to authenticated;

-- Every home starts with a guide that's switched off, and wording to change.
create function private.guide_starters(ws uuid, prop uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.guest_guides (workspace_id, property_id) values (ws, prop);
  insert into public.guide_sections (workspace_id, property_id, position, title, body) values
    (ws, prop, 100, 'House rules', E'- No smoking inside.\n- No parties or events.\n- Please keep noise down at night.\n- Only guests on the booking can stay over.'),
    (ws, prop, 900000, 'Before you leave', E'- Put rubbish in the outside bins.\n- Load the dishwasher or wash up.\n- Turn off lights, heating and cooling.\n- Close the windows and lock up.\n- Put the keys back where you found them.');
$$;
create function private.start_guide() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.guide_starters(new.workspace_id, new.id);
  return null;
end;
$$;
create trigger start_guide after insert on public.properties for each row execute function private.start_guide();
select private.guide_starters(workspace_id, id) from public.properties;

-- What a guest sees. Only the parts that are switched on ever leave the database.
create function private.guide_data(prop uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', p.name, 'town', p.town, 'photo', p.photo_path is not null, 'host', w.host_name, 'country', w.country, 'zone', w.time_zone,
    'welcome', g.welcome, 'off', g.off,
    'arrive', case when not 'arrive' = any (g.off) then jsonb_build_object('checkin', p.checkin_time, 'checkout', p.checkout_time, 'address', coalesce(i.address, '')) end,
    'entry', case when not 'entry' = any (g.off) then coalesce(i.getting_in, '') else '' end,
    'parking', case when not 'parking' = any (g.off) then coalesce(i.parking, '') else '' end,
    'wifi', case when not 'wifi' = any (g.off) and coalesce(i.wifi_name, '') <> '' then jsonb_build_object('name', i.wifi_name, 'password', i.wifi_password) end,
    'know', case when not 'know' = any (g.off) then coalesce(i.good_to_know, '') else '' end,
    'pets', case when not 'pets' = any (g.off) then p.pets_allowed end,
    'bins', case when not 'bins' = any (g.off) then (select jsonb_build_object('day', b.collection_day, 'weekly', b.weekly, 'alt', b.alternating,
      'altFirst', b.alternate_first, 'altDate', coalesce(b.alternate_week_of::text, '')) from public.property_bins b where b.property_id = p.id) end,
    'phone', case when not 'help' = any (g.off) then w.guest_phone else '' end,
    'asks', case when not 'help' = any (g.off) then g.asks else '' end,
    'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'body', s.body, 'photo', s.photo_path is not null) order by s.position, s.created_at)
      from public.guide_sections s where s.property_id = p.id), '[]'::jsonb))
  from public.properties p
  join public.workspaces w on w.id = p.workspace_id
  join public.guest_guides g on g.property_id = p.id
  left join public.guest_info i on i.property_id = p.id
  where p.id = prop;
$$;

create function private.guide_page(guide_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.guide_data(g.property_id) from public.guest_guides g where g.key = guide_key and g.live;
$$;
create function private.guide_preview(prop uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.guide_data(p.id) from public.properties p where p.id = prop and private.owns_workspace(p.workspace_id);
$$;
-- Photos live in the private bucket, so this says which file a guide's link may open.
-- No section means the photo of the home.
create function private.guide_photo(guide_key text, section uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when section is null then p.photo_path
    else (select s.photo_path from public.guide_sections s where s.id = section and s.property_id = p.id) end
  from public.guest_guides g join public.properties p on p.id = g.property_id where g.key = guide_key and g.live;
$$;
-- The storage rule for guests: this one file, and only when the request carries the guide's key.
create function private.guide_shows(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guest_guides g join public.properties p on p.id = g.property_id
    where g.live and g.key = nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-guide-key'
      and (p.photo_path = path or exists (select 1 from public.guide_sections s where s.property_id = p.id and s.photo_path = path)));
$$;
create policy "guests see guide photos" on storage.objects for select to anon
  using (bucket_id = 'property-photos' and private.guide_shows(name));

-- A new link, so the old one stops working.
create function private.new_guide_key(prop uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.guest_guides set key = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
    where property_id = prop and private.owns_workspace(workspace_id);
  return found;
end;
$$;

create function public.guide_page(guide_key text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.guide_page(guide_key) $$;
create function public.guide_preview(prop uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.guide_preview(prop) $$;
create function public.guide_photo(guide_key text, section uuid default null) returns text
language sql stable security invoker set search_path = '' as $$ select private.guide_photo(guide_key, section) $$;
create function public.new_guide_key(prop uuid) returns boolean
language sql security invoker set search_path = '' as $$ select private.new_guide_key(prop) $$;


revoke all on function private.guide_starters(uuid, uuid), private.start_guide(), private.guide_data(uuid), private.guide_page(text),
  private.guide_preview(uuid), private.guide_photo(text, uuid), private.guide_shows(text), private.new_guide_key(uuid) from public;
revoke all on function public.guide_page(text), public.guide_preview(uuid), public.guide_photo(text, uuid), public.new_guide_key(uuid) from public, anon, authenticated;
grant execute on function private.guide_page(text), public.guide_page(text), private.guide_photo(text, uuid), public.guide_photo(text, uuid) to anon, authenticated;
grant execute on function private.guide_shows(text) to anon;
grant execute on function private.guide_preview(uuid), public.guide_preview(uuid), private.new_guide_key(uuid), public.new_guide_key(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
