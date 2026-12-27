-- Host Tracker, step 4: cleaner close-outs. When a cleaner finishes, they say what
-- needs restocking, report damage and add photos. That marks the clean finished and
-- the items low on the host's restock list. Cleaners still can't read any table.

begin;

create table public.closeouts (
  clean_id uuid primary key,
  workspace_id uuid not null,
  property_id uuid not null,
  cleaner_name text not null,
  clean_date date not null,
  restock text[] not null default '{}',
  damage boolean not null default false,
  damage_text text not null default '' check (length(damage_text) <= 1000),
  notes text not null default '' check (length(notes) <= 1000),
  photos text[] not null default '{}' check (cardinality(photos) <= 10),
  created_at timestamptz not null default now(),
  acked_at timestamptz, -- the host has seen it ("Got it")
  foreign key (workspace_id, clean_id) references public.cleans (workspace_id, id) on delete cascade,
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.closeouts (workspace_id, clean_id);
create index on public.closeouts (workspace_id, property_id);
alter table public.closeouts enable row level security;
create policy "owner only" on public.closeouts for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
revoke all on public.closeouts from anon, authenticated;
grant select, update (acked_at) on public.closeouts to authenticated;

-- ---------------------------------------------------------------- photos
-- Private bucket: workspace/clean/photo.jpg. The cleaner with the job can add
-- photos until it's closed out. Only the host can open them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clean-photos', 'clean-photos', false, 5242880, array['image/jpeg']);

create function private.can_close(clean uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_job(clean)
    and exists (select 1 from public.cleans where id = clean and clean_date between private.today() - 7 and private.today())
    and not exists (select 1 from public.closeouts where clean_id = clean);
$$;

create function private.can_add_photo(path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  p text[] := string_to_array(path, '/');
begin
  if path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  return exists (select 1 from public.cleans where id = p[2]::uuid and workspace_id = p[1]::uuid)
    and private.can_close(p[2]::uuid)
    -- some spare for tries that failed part-way
    and (select count(*) from storage.objects where bucket_id = 'clean-photos' and name like p[1] || '/' || p[2] || '/%') < 30;
end;
$$;

create policy "cleaner adds clean photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'clean-photos' and private.can_add_photo(name));
create policy "owner reads clean photos" on storage.objects for select to authenticated
  using (bucket_id = 'clean-photos' and exists (
    select 1 from public.workspaces w
    where w.owner_id = (select auth.uid()) and w.id::text = (storage.foldername(name))[1]));

-- ------------------------------------------------------- closing out

create function private.close_job(clean uuid, restock text[], damage boolean, damage_text text, notes text, photos text[]) returns boolean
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

  insert into public.closeouts (clean_id, workspace_id, property_id, cleaner_name, clean_date, restock, damage, damage_text, notes, photos)
    select c.id, c.workspace_id, c.property_id, k.name, c.clean_date, items, damage,
      case when damage then btrim(damage_text) else '' end, btrim(notes), photos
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

-- A close-out now does this job.
drop function public.finish_job(uuid);
drop function private.finish_job(uuid);

-- As in 0005, plus whether it's been closed out.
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

-- As in 0005, but a job stays listed for a week until it's closed out.
create or replace function private.cleaner_home() returns jsonb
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
        (c.cleaner_id = k.id and c.clean_date >= private.today()
          - case when exists (select 1 from public.closeouts o where o.clean_id = c.id) then 0 else 7 end)
        or (c.cleaner_id is null and not c.host_cleans and c.done_at is null
          and c.clean_date >= private.today() and c.clean_date < private.today() + 21))));
$$;

-- As in 0005, plus the names (not counts) on the restock list, and where photos go.
create or replace function private.job_sheet(clean uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.job(c, k) || jsonb_build_object(
    'entry', case when c.clean_date = private.today() then v.entry_notes end,
    'can_close', private.can_close(c.id),
    'folder', c.workspace_id || '/' || c.id,
    'stock', (select coalesce(jsonb_agg(s.name order by s.created_at), '[]') from public.stock_items s where s.property_id = c.property_id),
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

revoke all on function private.can_close(uuid), private.can_add_photo(text),
  private.close_job(uuid, text[], boolean, text, text, text[]) from public;
grant execute on function private.can_add_photo(text), private.close_job(uuid, text[], boolean, text, text, text[]) to authenticated;
create function public.close_job(clean uuid, restock text[], damage boolean, damage_text text, notes text, photos text[]) returns boolean
language sql security invoker set search_path = '' as $$ select private.close_job(clean, restock, damage, damage_text, notes, photos) $$;
revoke all on function public.close_job(uuid, text[], boolean, text, text, text[]) from public, anon, authenticated;
grant execute on function public.close_job(uuid, text[], boolean, text, text, text[]) to authenticated;

commit;
