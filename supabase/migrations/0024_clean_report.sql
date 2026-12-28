-- Host Tracker: the host builds each home's clean report. They choose which parts the
-- cleaner fills in and add questions of their own.

begin;

create table public.report_forms (
  property_id uuid primary key,
  workspace_id uuid not null,
  guests boolean not null default true,  -- how the guests left it
  restock boolean not null default true,
  damage boolean not null default true,
  photos boolean not null default true,  -- extra photos, besides the rooms the host asked for
  notes boolean not null default true,
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.report_forms (workspace_id, property_id);
create table public.report_questions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  position int not null default 1000,
  label text not null check (length(btrim(label)) between 1 and 120),
  kind text not null check (kind in ('yesno', 'text')),
  required boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.report_questions (workspace_id, property_id);

do $$
declare t text;
begin
  foreach t in array array['report_forms', 'report_questions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.closeouts add column answers jsonb not null default '[]'; -- [{"q": question, "a": answer}]
-- Parts the host had turned off, so "not asked" never reads as "no damage".
alter table public.closeouts add column not_asked text[] not null default '{}';

-- What the cleaner answered, tidied, or '' for nothing usable.
create function private.answer_to(q public.report_questions, answers jsonb) returns text
language sql immutable set search_path = '' as $$
  select case when q.kind = 'yesno' and answers ->> q.id::text not in ('Yes', 'No') then ''
    else coalesce(left(btrim(answers ->> q.id::text), 500), '') end;
$$;

create or replace function private.sheet_of(clean uuid) returns jsonb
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
    'form', (select jsonb_build_object('guests', f.guests, 'restock', f.restock, 'damage', f.damage, 'photos', f.photos, 'notes', f.notes)
        from public.report_forms f where f.property_id = c.property_id),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'label', q.label, 'kind', q.kind, 'required', q.required)
        order by q.position, q.created_at), '[]') from public.report_questions q where q.property_id = c.property_id),
    'ticks', (select coalesce(jsonb_agg(t.item_id), '[]') from public.clean_ticks t where t.clean_id = c.id))
  from public.cleans c
  join public.cleaners k on k.id = c.cleaner_id
  left join public.property_private v on v.property_id = c.property_id
  left join public.property_bins n on n.property_id = c.property_id
  where c.id = clean;
$$;

drop function public.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[]);
drop function private.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[]);
create FUNCTION private.close_job(clean uuid, restock text[], damage boolean, damage_text text, notes text, photos text[], guest_condition text, guest_ticks text[], guest_note text, rooms uuid[], answers jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.cleans;
  items text[];
  names text[];
  said jsonb;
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

  -- The host's own questions. Kept with their wording, so a report still reads right if a question changes later.
  if exists (select 1 from public.report_questions q where q.property_id = c.property_id and q.required
      and private.answer_to(q, close_job.answers) = '') then
    raise exception 'answer missing' using errcode = 'HT001';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('q', q.label, 'a', private.answer_to(q, close_job.answers)) order by q.position, q.created_at), '[]') into said
    from public.report_questions q where q.property_id = c.property_id and private.answer_to(q, close_job.answers) <> '';

  insert into public.closeouts (clean_id, workspace_id, property_id, cleaner_name, clean_date, restock, damage, damage_text, notes, photos,
      guest_condition, guest_ticks, guest_note, photo_rooms, answers, not_asked)
    select c.id, c.workspace_id, c.property_id, k.name, c.clean_date, items, damage,
      case when damage then btrim(damage_text) else '' end, btrim(notes), photos,
      guest_condition, array(select distinct t from unnest(guest_ticks) t), btrim(guest_note), names, said,
      array_remove(array[case when not f.ask_restock and cardinality(items) = 0 then 'restock' end, case when not f.ask_damage and not close_job.damage then 'damage' end], null)
    from public.cleaners k left join (select x.restock as ask_restock, x.damage as ask_damage from public.report_forms x where x.property_id = c.property_id) f on true where k.id = c.cleaner_id;
  update public.cleans set done_at = coalesce(done_at, now()) where id = c.id;

  update public.stock_items s set have = least(s.have, s.low)
    where s.property_id = c.property_id and lower(btrim(s.name)) in (select lower(i) from unnest(items) i);
  insert into public.stock_items (workspace_id, property_id, name, low, have)
    select c.workspace_id, c.property_id, i.name, 1, 1 from unnest(items) as i (name)
    where not exists (select 1 from public.stock_items s where s.property_id = c.property_id and lower(btrim(s.name)) = lower(i.name));
  return true;
end;
$function$;

revoke all on function private.answer_to(public.report_questions, jsonb), private.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[], jsonb) from public;
grant execute on function private.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[], jsonb) to authenticated;
create function public.close_job(clean uuid, restock text[], damage boolean, damage_text text, notes text, photos text[],
  guest_condition text default '', guest_ticks text[] default '{}', guest_note text default '', rooms uuid[] default '{}', answers jsonb default '{}') returns boolean
language sql volatile security invoker set search_path = '' as $$
  select private.close_job(clean, restock, damage, damage_text, notes, photos, guest_condition, guest_ticks, guest_note, rooms, answers) $$;
revoke all on function public.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[], jsonb) from public, anon, authenticated;
grant execute on function public.close_job(uuid, text[], boolean, text, text, text[], text, text[], text, uuid[], jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';
