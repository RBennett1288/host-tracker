-- Host Tracker: "View as". A host, or someone who helps run their homes, can look at the app
-- the way one of their own cleaners sees it. Looking only: everything a cleaner can tap still
-- checks that it's the cleaner who is signed in. A cleaner's work for other hosts never shows.

begin;

-- ------------------------------------------------- the cleaner's pages, for one named cleaner
-- These don't check who is asking, so nobody can call them directly.

create function private.jobs_of(ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.job(c, k) order by c.clean_date, c.id), '[]')
  from public.cleaners k
  join private.cleaner_homes cp on cp.cleaner_id = k.id
  join public.cleans c on c.property_id = cp.property_id
  where k.id = any (ids) and (
    (c.cleaner_id = k.id and c.clean_date >= private.today(c.workspace_id)
      - case when exists (select 1 from public.closeouts o where o.clean_id = c.id) then 0 else 7 end)
    or (c.cleaner_id is null and not c.host_cleans and c.done_at is null
      and c.clean_date >= private.today(c.workspace_id) and c.clean_date < private.today(c.workspace_id) + 21));
$$;

create function private.job_of(clean uuid, cleaner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cleans c
    join private.cleaner_homes cp on cp.cleaner_id = c.cleaner_id and cp.property_id = c.property_id
    where c.id = clean and c.cleaner_id = cleaner);
$$;

create function private.report_open(clean uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cleans where id = clean and clean_date between private.today(workspace_id) - 7 and private.today(workspace_id))
    and not exists (select 1 from public.closeouts where clean_id = clean);
$$;

create function private.sheet_of(clean uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.job(c, k) || jsonb_build_object(
    'entry', case when c.clean_date = private.today(c.workspace_id) then v.entry_notes end,
    'can_close', private.report_open(c.id),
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
  where c.id = clean;
$$;

create function private.pay_of(ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id, 'name', k.name, 'host', w.host_name, 'folder', w.id || '/' || k.id,
    'country', w.country, 'currency', w.currency, 'today', private.today(w.id),
    'details', (select to_jsonb(d) - 'cleaner_id' - 'workspace_id' - 'updated_at' - 'bank_changed_at' from public.cleaner_details d where d.cleaner_id = k.id),
    'cleans', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'property', p.name, 'date', c.clean_date) order by c.clean_date), '[]')
      from private.unbilled(k) c join public.properties p on p.id = c.property_id),
    'invoices', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'amount', i.amount, 'date', i.on_date, 'note', i.note, 'file', i.file_path,
        'cleans', cardinality(i.clean_ids), 'paid_on', i.paid_on, 'returned', i.returned_at is not null, 'returned_note', i.returned_note) order by i.created_at desc), '[]')
      from (select * from public.cleaner_invoices x where x.cleaner_id = k.id and x.user_id = k.user_id order by x.created_at desc limit 100) i)
    ) order by k.created_at), '[]')
  from public.cleaners k join public.workspaces w on w.id = k.workspace_id where k.id = any (ids);
$$;

-- ------------------------------------------------- the signed-in cleaner: same answers as before

create function private.my_rows() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k.id), '{}') from public.cleaners k where k.user_id = auth.uid();
$$;
create or replace function private.my_job(clean uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cleaners k where k.user_id = auth.uid() and private.job_of(clean, k.id));
$$;
create or replace function private.can_close(clean uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_job(clean) and private.report_open(clean);
$$;
create or replace function private.cleaner_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'names', (select coalesce(jsonb_agg(distinct k.name), '[]') from public.cleaners k where k.user_id = auth.uid()),
    'invites', (
      select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'host', w.host_name,
        'properties', (select coalesce(jsonb_agg(p.name order by p.position), '[]') from private.cleaner_homes cp
          join public.properties p on p.id = cp.property_id where cp.cleaner_id = k.id)) order by k.created_at), '[]')
      from public.cleaners k join public.workspaces w on w.id = k.workspace_id
      where k.user_id is null and k.email = private.my_email()),
    'jobs', private.jobs_of(private.my_rows()));
$$;
create or replace function private.job_sheet(clean uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.my_job(clean) then private.sheet_of(clean) end;
$$;
create or replace function private.cleaner_pay() returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.pay_of(private.my_rows());
$$;

-- ------------------------------------------------- the host, looking as one of their cleaners

create function private.runs_cleaner(cleaner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cleaners k where k.id = cleaner and private.owns_workspace(k.workspace_id));
$$;
create function private.view_home(cleaner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.runs_cleaner(cleaner) then jsonb_build_object(
    'names', (select jsonb_build_array(k.name) from public.cleaners k where k.id = cleaner),
    'invites', '[]'::jsonb, 'jobs', private.jobs_of(array[cleaner])) end;
$$;
create function private.view_job(cleaner uuid, clean uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.runs_cleaner(cleaner) and private.job_of(clean, cleaner) then private.sheet_of(clean) end;
$$;
create function private.view_pay(cleaner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.runs_cleaner(cleaner) then private.pay_of(array[cleaner]) end;
$$;

revoke all on function private.jobs_of(uuid[]), private.job_of(uuid, uuid), private.report_open(uuid), private.sheet_of(uuid), private.pay_of(uuid[]), private.my_rows(),
  private.runs_cleaner(uuid), private.view_home(uuid), private.view_job(uuid, uuid), private.view_pay(uuid) from public;
grant execute on function private.view_home(uuid), private.view_job(uuid, uuid), private.view_pay(uuid) to authenticated;

create function public.view_home(cleaner uuid) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.view_home(cleaner) $$;
create function public.view_job(cleaner uuid, clean uuid) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.view_job(cleaner, clean) $$;
create function public.view_pay(cleaner uuid) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.view_pay(cleaner) $$;
revoke all on function public.view_home(uuid), public.view_job(uuid, uuid), public.view_pay(uuid) from public, anon, authenticated;
grant execute on function public.view_home(uuid), public.view_job(uuid, uuid), public.view_pay(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
