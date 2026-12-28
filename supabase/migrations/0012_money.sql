-- Host Tracker, step 6: costs with receipt photos, other income, and mortgage
-- payments (whole or in parts). Hosts and managers only; cleaners never see it.

begin;

alter table public.cleans add constraint cleans_ws_id_key unique (workspace_id, id);

create table public.money_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  property_id uuid, -- none = shared by all homes
  clean_id uuid,    -- when it's a cleaner's pay for one clean
  kind text not null check (kind in ('cost', 'income')),
  what text not null check (length(btrim(what)) between 1 and 120),
  category text not null check (length(category) between 1 and 40),
  amount numeric(10,2) not null check (amount > 0),
  tax numeric(10,2) check (tax >= 0 and tax <= amount), -- the GST or VAT inside the amount
  on_date date not null,
  receipt_path text check (receipt_path like workspace_id::text || '/%'),
  created_at timestamptz not null default now(),
  unique (clean_id), -- a clean is paid once
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade,
  foreign key (workspace_id, clean_id) references public.cleans (workspace_id, id) on delete set null (clean_id)
);
create index on public.money_items (workspace_id, on_date);
create index on public.money_items (workspace_id, property_id);
create index on public.money_items (workspace_id, clean_id);

create table public.mortgage_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  month date not null check (extract(day from month) = 1), -- the month it goes towards
  amount numeric(10,2) not null check (amount > 0),
  owed numeric(10,2) not null check (owed > 0), -- the monthly amount at the time, so a later change can't reopen paid months
  paid_on date not null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.mortgage_payments (workspace_id, property_id, month);

do $$
declare t text;
begin
  foreach t in array array['money_items', 'mortgage_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select, insert, update, delete on public.money_items to authenticated;
grant select, insert, delete on public.mortgage_payments to authenticated;

-- ------------------------------------------------- receipt photos (private)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg']);
create policy "owner reads receipts" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and private.owns_folder(name));
create policy "owner adds receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and private.owns_folder(name));
create policy "owner deletes receipts" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and private.owns_folder(name));

-- ------------------------------------------------- a mortgage for each home

alter table public.property_private
  add column mortgage_amount numeric(12,2) check (mortgage_amount >= 0),
  add column mortgage_due_day int check (mortgage_due_day between 1 and 31);
-- There was one figure for everything until now: it goes to the first home.
update public.property_private v set mortgage_amount = w.mortgage_amount, mortgage_due_day = w.mortgage_due_day
  from public.workspaces w
  where w.id = v.workspace_id
    and v.property_id = (select p.id from public.properties p where p.workspace_id = w.id order by p.position limit 1);

do $$
declare
  fn regprocedure := 'public.save_setup(jsonb, uuid)'::regprocedure;
  body text := pg_get_functiondef(fn);
  s text[];
begin
  foreach s slice 1 in array array[
    [$x$    mortgage_amount = (payload->>'mortgage_amount')::numeric,
    mortgage_due_day = (payload->>'mortgage_due_day')::int,
$x$, ''],
    [$x$ical_airbnb, ical_booking, ical_stayz)$x$, $x$ical_airbnb, ical_booking, ical_stayz, mortgage_amount, mortgage_due_day)$x$],
    [$x$p->>'ical_booking', p->>'ical_stayz')$x$, $x$p->>'ical_booking', p->>'ical_stayz', (p->>'mortgage_amount')::numeric, (p->>'mortgage_due_day')::int)$x$],
    [$x$ical_stayz = excluded.ical_stayz;$x$, $x$ical_stayz = excluded.ical_stayz,
        -- A page opened before this existed doesn't send it: leave what's there.
        mortgage_amount = case when p ? 'mortgage_amount' then excluded.mortgage_amount else property_private.mortgage_amount end,
        mortgage_due_day = case when p ? 'mortgage_due_day' then excluded.mortgage_due_day else property_private.mortgage_due_day end;$x$]
  ] loop
    if (length(body) - length(replace(body, s[1], ''))) / length(s[1]) <> 1 then raise exception 'save_setup: check %', s[1]; end if;
    body := replace(body, s[1], s[2]);
  end loop;
  execute body;
end $$;
alter table public.workspaces drop column mortgage_amount, drop column mortgage_due_day;

notify pgrst, 'reload schema';
commit;
