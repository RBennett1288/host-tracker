-- Host Tracker: getting cleaners paid. Each cleaner keeps their own payment details and
-- sends invoices from their jobs page. The host sees both, pays them from their own bank,
-- and marks the invoice paid, which adds it to their costs. Cleaners only ever see their own.

begin;

create table public.cleaner_details (
  cleaner_id uuid primary key,
  workspace_id uuid not null,
  pay_name text not null default '' check (length(pay_name) <= 120),   -- their name, or their business
  tax_id text not null default '' check (length(tax_id) <= 30),        -- ABN in Australia
  phone text not null default '' check (length(phone) <= 30),
  account_name text not null default '' check (length(account_name) <= 120),
  bank_code text not null default '' check (length(bank_code) <= 20),  -- BSB in Australia
  account_number text not null default '' check (length(account_number) <= 40),
  updated_at timestamptz not null default now(),
  bank_changed_at timestamptz, -- when they swapped to a different account, so the host can check
  foreign key (workspace_id, cleaner_id) references public.cleaners (workspace_id, id) on delete cascade
);
create index on public.cleaner_details (workspace_id, cleaner_id);

create table public.cleaner_invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  cleaner_id uuid,           -- none once the cleaner has been removed; the record stays
  user_id uuid,              -- who sent it
  cleaner_name text not null,
  number text not null default '' check (length(number) <= 40),
  amount numeric(10,2) not null check (amount > 0),
  on_date date not null,
  note text not null default '' check (length(note) <= 500),
  file_path text check (file_path like workspace_id::text || '/%'),
  clean_ids uuid[] not null default '{}' check (cardinality(clean_ids) <= 100),
  paid_on date,
  returned_note text not null default '' check (length(returned_note) <= 500),
  returned_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, cleaner_id) references public.cleaners (workspace_id, id) on delete set null (cleaner_id)
);
create index on public.cleaner_invoices (workspace_id, cleaner_id);
create index on public.cleaner_invoices (user_id);
create index on public.cleaner_invoices using gin (clean_ids);

-- What an invoice added to the host's costs, so it can be taken back.
alter table public.money_items add column invoice_id uuid,
  add foreign key (workspace_id, invoice_id) references public.cleaner_invoices (workspace_id, id) on delete set null (invoice_id);
create index on public.money_items (workspace_id, invoice_id);

do $$
declare t text;
begin
  foreach t in array array['cleaner_details', 'cleaner_invoices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    -- Hosts read these. Only the cleaner can write them, through the functions below.
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- A new email address is a new person, who mustn't see the last one's bank details.
create or replace function private.unlink_cleaner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email <> old.email then
    new.user_id := null;
    delete from public.cleaner_details where cleaner_id = old.id;
  end if;
  return new;
end;
$$;

-- ------------------------------------------------- the invoice files (private)
-- workspace/cleaner/file. The cleaner adds and reads their own; the host reads them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('invoices', 'invoices', false, 5242880, array['image/jpeg', 'application/pdf']);

create function private.can_add_invoice(path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare p text[] := string_to_array(path, '/');
begin
  if path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|pdf)$' then return false; end if;
  return exists (select 1 from public.cleaners k where k.id = p[2]::uuid and k.workspace_id = p[1]::uuid and k.user_id = auth.uid())
    and (select count(*) from storage.objects where bucket_id = 'invoices' and name like p[1] || '/' || p[2] || '/%') < 1000;
end;
$$;
create function private.sent_invoice(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cleaner_invoices i where i.file_path = path and i.user_id = auth.uid());
$$;
create policy "cleaner adds invoices" on storage.objects for insert to authenticated
  with check (bucket_id = 'invoices' and private.can_add_invoice(name));
create policy "cleaner reads own invoices" on storage.objects for select to authenticated
  using (bucket_id = 'invoices' and private.sent_invoice(name));
create policy "owner reads invoices" on storage.objects for select to authenticated
  using (bucket_id = 'invoices' and private.owns_folder(name));
create policy "owner deletes invoices" on storage.objects for delete to authenticated
  using (bucket_id = 'invoices' and exists (
    select 1 from public.workspaces w where w.id::text = split_part(name, '/', 1) and w.owner_id = (select auth.uid())));

create or replace function public.reset_photos(ws uuid) returns table (bucket text, path text)
language sql stable security invoker set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id in ('property-photos', 'clean-photos', 'receipts', 'invoices') and o.name like ws::text || '/%'
    and exists (select 1 from public.workspaces w where w.id = ws and w.owner_id = (select auth.uid()))
  limit 500;
$$;

-- ------------------------------------------------- the cleaner's side

-- Finished cleans they haven't invoiced for or been paid for.
create function private.unbilled(k public.cleaners) returns setof public.cleans
language sql stable security definer set search_path = '' as $$
  select c.* from public.cleans c
  where c.workspace_id = k.workspace_id and c.cleaner_id = k.id and c.done_at is not null
    and c.clean_date between private.today(c.workspace_id) - 120 and private.today(c.workspace_id)
    and not exists (select 1 from public.money_items m where m.clean_id = c.id)
    and not exists (select 1 from public.cleaner_invoices i where i.clean_ids @> array[c.id]);
$$;

-- One entry for each host they clean for. Nothing about the host's own money.
create function private.cleaner_pay() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id, 'name', k.name, 'host', w.host_name, 'folder', w.id || '/' || k.id,
    'country', w.country, 'currency', w.currency, 'today', private.today(w.id),
    'details', (select to_jsonb(d) - 'cleaner_id' - 'workspace_id' - 'updated_at' - 'bank_changed_at' from public.cleaner_details d where d.cleaner_id = k.id),
    'cleans', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'property', p.name, 'date', c.clean_date) order by c.clean_date), '[]')
      from private.unbilled(k) c join public.properties p on p.id = c.property_id),
    'invoices', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'amount', i.amount, 'date', i.on_date, 'note', i.note, 'file', i.file_path,
        'cleans', cardinality(i.clean_ids), 'paid_on', i.paid_on, 'returned', i.returned_at is not null, 'returned_note', i.returned_note) order by i.created_at desc), '[]')
      from (select * from public.cleaner_invoices x where x.cleaner_id = k.id and x.user_id = auth.uid() order by x.created_at desc limit 100) i)
    ) order by k.created_at), '[]')
  from public.cleaners k join public.workspaces w on w.id = k.workspace_id where k.user_id = auth.uid();
$$;

create function private.save_pay_details(cleaner uuid, details jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare k public.cleaners; old public.cleaner_details; swapped boolean;
begin
  select * into k from public.cleaners where id = cleaner and user_id = auth.uid() for update;
  if k.id is null then return false; end if;
  select * into old from public.cleaner_details where cleaner_id = k.id;
  swapped := coalesce(old.account_number, '') <> '' and (old.account_number, old.bank_code) is distinct from (btrim(details ->> 'account_number'), btrim(details ->> 'bank_code'));
  insert into public.cleaner_details as d (cleaner_id, workspace_id, pay_name, tax_id, phone, account_name, bank_code, account_number)
    values (k.id, k.workspace_id, btrim(details ->> 'pay_name'), btrim(details ->> 'tax_id'), btrim(details ->> 'phone'), btrim(details ->> 'account_name'), btrim(details ->> 'bank_code'), btrim(details ->> 'account_number'))
  on conflict (cleaner_id) do update set pay_name = excluded.pay_name, tax_id = excluded.tax_id, phone = excluded.phone, account_name = excluded.account_name,
    bank_code = excluded.bank_code, account_number = excluded.account_number, updated_at = now(), bank_changed_at = case when swapped then now() else d.bank_changed_at end;
  if swapped then
    perform private.push_hosts(k.workspace_id, k.name || ' changed their bank details', 'Check with them before you next pay them.', '/cleaning/pay');
  end if;
  return true;
end;
$$;

create function private.send_invoice(cleaner uuid, number text, amount numeric, on_date date, note text, file text, cleans uuid[]) returns boolean
language plpgsql security definer set search_path = '' as $$
declare k public.cleaners; list uuid[]; cur text;
begin
  -- Two taps at once wait for each other here.
  select * into k from public.cleaners where id = cleaner and user_id = auth.uid() for update;
  if k.id is null then return false; end if;
  select coalesce(array_agg(distinct x), '{}') into list from unnest(send_invoice.cleans) x;
  if exists (select 1 from unnest(list) x where x not in (select u.id from private.unbilled(k) u)) then return false; end if;
  if on_date > private.today(k.workspace_id) then return false; end if;
  if file is not null and (file not like k.workspace_id || '/' || k.id || '/%'
      or not exists (select 1 from storage.objects o where o.bucket_id = 'invoices' and o.name = file)
      or exists (select 1 from public.cleaner_invoices i where i.file_path = file)) then return false; end if;
  if (select count(*) from public.cleaner_invoices i where i.cleaner_id = k.id and i.created_at > now() - interval '1 day') >= 20 then return false; end if;
  insert into public.cleaner_invoices (workspace_id, cleaner_id, user_id, cleaner_name, number, amount, on_date, note, file_path, clean_ids)
    values (k.workspace_id, k.id, auth.uid(), k.name, btrim(send_invoice.number), send_invoice.amount, send_invoice.on_date, btrim(send_invoice.note), file, list);
  select w.currency into cur from public.workspaces w where w.id = k.workspace_id;
  perform private.push_hosts(k.workspace_id, 'Invoice from ' || k.name, to_char(send_invoice.amount, 'FM999,999,990.00') || ' ' || cur
    || case cardinality(list) when 0 then '' when 1 then ' for 1 clean' else ' for ' || cardinality(list) || ' cleans' end || '. Tap to see it.', '/cleaning/pay');
  return true;
end;
$$;

-- Take back one that hasn't been paid, so its cleans can go on another.
create function private.withdraw_invoice(invoice uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.cleaner_invoices where id = invoice and user_id = auth.uid() and paid_on is null;
  return found;
end;
$$;

-- ------------------------------------------------- the host's side

-- Goes to whoever sent the invoice, even if the cleaner's email has since been given to someone else.
create function private.tell_cleaner(sender uuid, title text, body text) returns void
language sql security definer set search_path = '' as $$
  insert into private.push_queue (device_id, title, body, url)
    select d.id, tell_cleaner.title, tell_cleaner.body, '/jobs/pay' from public.push_devices d where d.user_id = sender;
$$;

-- Paid: it goes in the costs, split between homes by the length of each clean.
create function private.pay_invoice(invoice uuid, paid date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare i public.cleaner_invoices; r record; spare numeric; share numeric; what text;
begin
  select * into i from public.cleaner_invoices where id = invoice for update;
  if i.id is null or not private.owns_workspace(i.workspace_id) or i.paid_on is not null or paid is null or paid > private.today(i.workspace_id) then return false; end if;
  update public.cleaner_invoices set paid_on = paid, returned_at = null, returned_note = '' where id = i.id;
  what := left(i.cleaner_name || case when i.number = '' then ', invoice' else ', invoice ' || i.number end, 120);
  spare := i.amount;
  for r in
    select h.property_id, h.hours, sum(h.hours) over () as whole, row_number() over (order by h.property_id) = count(*) over () as last
    from (select c.property_id, sum(greatest(p.clean_hours, 0.1)) as hours from public.cleans c join public.properties p on p.id = c.property_id
      where c.id = any (i.clean_ids) and c.workspace_id = i.workspace_id group by c.property_id) h
    order by h.property_id
  loop
    share := case when r.last then spare else round(i.amount * r.hours / r.whole, 2) end;
    spare := spare - share;
    if share > 0 then
      insert into public.money_items (workspace_id, property_id, kind, what, category, amount, on_date, invoice_id)
        values (i.workspace_id, r.property_id, 'cost', what, 'Cleaning', share, paid, i.id);
    end if;
  end loop;
  if spare > 0 then -- no cleans ticked: it's their one home's, or shared by all
    insert into public.money_items (workspace_id, property_id, kind, what, category, amount, on_date, invoice_id)
      values (i.workspace_id, (select case when count(*) = 1 then min(cp.property_id::text)::uuid end from public.cleaner_properties cp where cp.cleaner_id = i.cleaner_id),
        'cost', what, 'Cleaning', spare, paid, i.id);
  end if;
  perform private.tell_cleaner(i.user_id, 'Invoice paid', to_char(i.amount, 'FM999,999,990.00') || ' marked as paid on ' || private.push_day(paid) || '.');
  return true;
end;
$$;
create function private.unpay_invoice(invoice uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare i public.cleaner_invoices;
begin
  select * into i from public.cleaner_invoices where id = invoice for update;
  if i.id is null or not private.owns_workspace(i.workspace_id) or i.paid_on is null then return false; end if;
  delete from public.money_items where workspace_id = i.workspace_id and invoice_id = i.id;
  update public.cleaner_invoices set paid_on = null where id = i.id;
  return true;
end;
$$;
create function private.return_invoice(invoice uuid, note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare i public.cleaner_invoices;
begin
  select * into i from public.cleaner_invoices where id = invoice for update;
  if i.id is null or not private.owns_workspace(i.workspace_id) or i.paid_on is not null or btrim(return_invoice.note) = '' then return false; end if;
  update public.cleaner_invoices set returned_at = now(), returned_note = btrim(return_invoice.note) where id = i.id;
  perform private.tell_cleaner(i.user_id, 'Invoice sent back', left(btrim(return_invoice.note), 150));
  return true;
end;
$$;

revoke all on function private.unlink_cleaner(), private.can_add_invoice(text), private.sent_invoice(text), private.unbilled(public.cleaners), private.cleaner_pay(),
  private.save_pay_details(uuid, jsonb), private.send_invoice(uuid, text, numeric, date, text, text, uuid[]), private.withdraw_invoice(uuid), private.tell_cleaner(uuid, text, text),
  private.pay_invoice(uuid, date), private.unpay_invoice(uuid), private.return_invoice(uuid, text) from public;
grant execute on function private.can_add_invoice(text), private.sent_invoice(text), private.cleaner_pay(), private.save_pay_details(uuid, jsonb),
  private.send_invoice(uuid, text, numeric, date, text, text, uuid[]), private.withdraw_invoice(uuid), private.pay_invoice(uuid, date), private.unpay_invoice(uuid), private.return_invoice(uuid, text) to authenticated;

create function public.cleaner_pay() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.cleaner_pay() $$;
create function public.save_pay_details(cleaner uuid, details jsonb) returns boolean language sql security invoker set search_path = '' as $$ select private.save_pay_details(cleaner, details) $$;
create function public.send_invoice(cleaner uuid, number text, amount numeric, on_date date, note text, file text, cleans uuid[]) returns boolean
language sql security invoker set search_path = '' as $$ select private.send_invoice(cleaner, number, amount, on_date, note, file, cleans) $$;
create function public.withdraw_invoice(invoice uuid) returns boolean language sql security invoker set search_path = '' as $$ select private.withdraw_invoice(invoice) $$;
create function public.pay_invoice(invoice uuid, paid date) returns boolean language sql security invoker set search_path = '' as $$ select private.pay_invoice(invoice, paid) $$;
create function public.unpay_invoice(invoice uuid) returns boolean language sql security invoker set search_path = '' as $$ select private.unpay_invoice(invoice) $$;
create function public.return_invoice(invoice uuid, note text) returns boolean language sql security invoker set search_path = '' as $$ select private.return_invoice(invoice, note) $$;
revoke all on function public.cleaner_pay(), public.save_pay_details(uuid, jsonb), public.send_invoice(uuid, text, numeric, date, text, text, uuid[]), public.withdraw_invoice(uuid),
  public.pay_invoice(uuid, date), public.unpay_invoice(uuid), public.return_invoice(uuid, text) from public, anon, authenticated;
grant execute on function public.cleaner_pay(), public.save_pay_details(uuid, jsonb), public.send_invoice(uuid, text, numeric, date, text, text, uuid[]), public.withdraw_invoice(uuid),
  public.pay_invoice(uuid, date), public.unpay_invoice(uuid), public.return_invoice(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
