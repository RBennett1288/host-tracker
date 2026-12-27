-- Host Tracker: managers, and emails with calendar invites for cleaners.
-- A manager can do everything the owner can, except choose who else is a manager.
-- Cleaners are unchanged: they still can't read any table.

begin;

-- -------------------------------------------------------------- managers

create table public.managers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  email text not null check (length(email) <= 254 and email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  user_id uuid references auth.users (id) on delete set null, -- filled in when they accept
  created_at timestamptz not null default now(),
  unique (workspace_id, email),
  unique (workspace_id, user_id)
);
create index on public.managers (user_id);
alter table public.managers enable row level security;

create function private.is_owner(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspaces w where w.id = ws and w.owner_id = (select auth.uid()));
$$;
revoke all on function private.is_owner(uuid) from public;
grant execute on function private.is_owner(uuid) to authenticated;

create policy "owner only" on public.managers for all to authenticated
  using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));
create policy "managers see themselves" on public.managers for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.managers from anon, authenticated;
-- user_id is left out: only accepting an invite may link a login.
grant select, delete, insert (workspace_id, name, email) on public.managers to authenticated;

-- Every "owner only" policy asks this. It now also says yes to the workspace's managers.
create or replace function private.owns_workspace(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspaces w where w.id = ws and w.owner_id = (select auth.uid()))
    or exists (select 1 from public.managers m where m.workspace_id = ws and m.user_id = (select auth.uid()));
$$;

create policy "manager reads" on public.workspaces for select to authenticated using (private.owns_workspace(id));
create policy "manager updates" on public.workspaces for update to authenticated
  using (private.owns_workspace(id)) with check (private.owns_workspace(id));
-- Nobody can hand a workspace to someone else.
revoke update on public.workspaces from authenticated;
grant update (cleaner_warning_days, self_clean, cleaner_rate, laundry_used, laundry_name, laundry_contact, laundry_bag_cost,
  mortgage_amount, mortgage_due_day, setup_done_at, host_name, country, currency, time_zone, tax_name, tax_rate)
  on public.workspaces to authenticated;

create function private.owns_folder(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspaces w where w.id::text = split_part(path, '/', 1) and private.owns_workspace(w.id));
$$;
revoke all on function private.owns_folder(text) from public;
grant execute on function private.owns_folder(text) to authenticated;
drop policy "owner reads property photos" on storage.objects;
drop policy "owner adds property photos" on storage.objects;
drop policy "owner deletes property photos" on storage.objects;
drop policy "owner reads clean photos" on storage.objects;
create policy "owner reads property photos" on storage.objects for select to authenticated
  using (bucket_id = 'property-photos' and private.owns_folder(name));
create policy "owner adds property photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'property-photos' and private.owns_folder(name));
create policy "owner deletes property photos" on storage.objects for delete to authenticated
  using (bucket_id = 'property-photos' and private.owns_folder(name));
create policy "owner reads clean photos" on storage.objects for select to authenticated
  using (bucket_id = 'clean-photos' and private.owns_folder(name));

create function private.manager_invites() returns table (id uuid, name text, host text)
language sql stable security definer set search_path = '' as $$
  select m.id, m.name, w.host_name from public.managers m join public.workspaces w on w.id = m.workspace_id
  where m.user_id is null and m.email = private.my_email() and w.owner_id <> auth.uid() order by m.created_at;
$$;
-- Returns the workspace they can now open, or nothing.
create function private.accept_manager(invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  update public.managers m set user_id = auth.uid()
    where m.id = invite and m.user_id is null and m.email = private.my_email()
      and not exists (select 1 from public.workspaces w where w.id = m.workspace_id and w.owner_id = auth.uid())
      and not exists (select 1 from public.managers x where x.workspace_id = m.workspace_id and x.user_id = auth.uid())
    returning m.workspace_id into ws;
  return ws;
end;
$$;
revoke all on function private.manager_invites(), private.accept_manager(uuid) from public;
grant execute on function private.manager_invites(), private.accept_manager(uuid) to authenticated;
create function public.manager_invites() returns table (id uuid, name text, host text)
language sql stable security invoker set search_path = '' as $$ select * from private.manager_invites() $$;
create function public.accept_manager(invite uuid) returns uuid
language sql security invoker set search_path = '' as $$ select private.accept_manager(invite) $$;
revoke all on function public.manager_invites(), public.accept_manager(uuid) from public, anon, authenticated;
grant execute on function public.manager_invites(), public.accept_manager(uuid) to authenticated;

-- --------------------------------- functions that looked for "my" workspace
-- They now take which one, because a manager may look after several.

create function private.pick_workspace(ws uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare found_ws uuid;
begin
  if ws is null then select w.id into found_ws from public.workspaces w where w.owner_id = auth.uid();
  elsif private.owns_workspace(ws) then found_ws := ws;
  end if;
  if found_ws is null then raise exception 'No workspace for this login'; end if;
  return found_ws;
end;
$$;
revoke all on function private.pick_workspace(uuid) from public;
grant execute on function private.pick_workspace(uuid) to authenticated;

drop function public.sync_begin();
drop function private.sync_begin();
create function private.sync_begin(ws uuid) returns text
language sql security definer set search_path = '' as $$ select private.new_sync_token(private.pick_workspace(ws)) $$;
create function public.sync_begin(ws uuid default null) returns text
language sql security invoker set search_path = '' as $$ select private.sync_begin(ws) $$;

drop function public.mail_key();
drop function private.mail_key();
create function private.mail_key(ws uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare key text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  insert into private.mail_keys (workspace_id, hash) values (private.pick_workspace(ws), sha256(convert_to(key, 'UTF8')))
    on conflict (workspace_id) do update set hash = excluded.hash, created_at = now(), seen_at = null;
  return key;
end;
$$;
create function public.mail_key(ws uuid default null) returns text
language sql security invoker set search_path = '' as $$ select private.mail_key(ws) $$;

drop function public.mail_status();
drop function private.mail_status();
create function private.mail_status(ws uuid) returns table (created_at timestamptz, seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select k.created_at, k.seen_at from private.mail_keys k where k.workspace_id = private.pick_workspace(ws);
$$;
create function public.mail_status(ws uuid default null) returns table (created_at timestamptz, seen_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.mail_status(ws) $$;

revoke all on function private.sync_begin(uuid), private.mail_key(uuid), private.mail_status(uuid),
  public.sync_begin(uuid), public.mail_key(uuid), public.mail_status(uuid) from public, anon, authenticated;
grant execute on function private.sync_begin(uuid), private.mail_key(uuid), private.mail_status(uuid),
  public.sync_begin(uuid), public.mail_key(uuid), public.mail_status(uuid) to authenticated;

-- Setup: say which workspace, and refuse to save over homes or cleaners someone
-- else added since this page was opened (saving would remove them).
do $do$
declare
  body text := pg_get_functiondef('public.save_setup(jsonb)'::regprocedure);
  was text;
begin
  was := body;
  body := replace(body, 'save_setup(payload jsonb)', 'save_setup(payload jsonb, ws_id uuid default null)');
  if body = was then raise exception 'save_setup: name'; end if;
  was := body;
  body := replace(body, 'select id into ws from public.workspaces where owner_id = auth.uid();', 'ws := private.pick_workspace(ws_id);');
  if body = was then raise exception 'save_setup: workspace'; end if;
  was := body;
  body := replace(body, $x$  if ws is null then raise exception 'No workspace for this login'; end if;$x$, $x$  if payload ? 'known' and exists (
      select 1 from (select id from public.properties where workspace_id = ws union all select id from public.cleaners where workspace_id = ws) h
      where not payload->'known' ? h.id::text
        and not exists (select 1 from jsonb_array_elements((payload->'properties') || (payload->'cleaners')) x where x->>'id' = h.id::text)) then
    raise exception 'Changed by someone else' using errcode = 'HT001';
  end if;$x$);
  if body = was then raise exception 'save_setup: check'; end if;
  drop function public.save_setup(jsonb);
  execute body;
end;
$do$;
revoke all on function public.save_setup(jsonb, uuid) from public, anon;
grant execute on function public.save_setup(jsonb, uuid) to authenticated;

-- ------------------------------------------------------ emails to cleaners
-- One row per clean and cleaner: what their calendar was last told. The app compares
-- that with who has each clean now, so however a clean changes (a new cleaner, new
-- dates from Airbnb, a cancelled booking), the right email goes out, and only once.
-- No links to cleans or cleaners: the row must outlive them to send the cancellation.

create table public.job_mail (
  clean_id uuid not null,
  cleaner_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  told jsonb,        -- what's in their calendar; null = nothing
  pending jsonb,     -- what the email being sent says; null = "it's off"
  seq int not null default 0,
  tries int not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  error text not null default '' check (length(error) <= 300),
  primary key (clean_id, cleaner_id)
);
create index on public.job_mail (workspace_id);
alter table public.job_mail enable row level security;
create policy "owner only" on public.job_mail for select to authenticated using (private.owns_workspace(workspace_id));
revoke all on public.job_mail from anon, authenticated;
grant select on public.job_mail to authenticated;

-- Emails that need to go out now. Only to cleaners who have joined, and never any
-- guest details, prices or the way in.
create function private.job_mail_due(ws uuid) returns table (clean_id uuid, cleaner_id uuid, details jsonb)
language sql stable security definer set search_path = '' set timezone = 'UTC' as $$
  with want as (
    select c.id as clean_id, k.id as cleaner_id, jsonb_build_object(
      'email', k.email, 'name', k.name, 'property', p.name, 'town', p.town, 'date', c.clean_date,
      'start', (c.clean_date + p.checkout_time) at time zone w.time_zone,
      'end', (c.clean_date + p.checkout_time) at time zone w.time_zone + p.clean_hours * interval '1 hour') as details
    from public.cleans c
    join public.workspaces w on w.id = c.workspace_id
    join public.properties p on p.id = c.property_id
    join public.cleaners k on k.id = c.cleaner_id and k.user_id is not null
    join public.cleaner_properties cp on cp.cleaner_id = k.id and cp.property_id = p.id
    where c.workspace_id = ws and c.done_at is null and c.clean_date >= private.today(ws)
  ), diff as (
    select t.clean_id, t.cleaner_id, t.details from want t
      left join public.job_mail m on m.clean_id = t.clean_id and m.cleaner_id = t.cleaner_id
      where m.told is distinct from t.details
    union all
    select m.clean_id, m.cleaner_id, null from public.job_mail m
      where m.workspace_id = ws and m.told is not null and (m.told->>'end')::timestamptz > now()
        and not exists (select 1 from public.cleans c
          join public.cleaner_properties cp on cp.cleaner_id = c.cleaner_id and cp.property_id = c.property_id
          where c.id = m.clean_id and c.cleaner_id = m.cleaner_id)
  )
  select d.clean_id, d.cleaner_id, d.details from diff d
  left join public.job_mail m on m.clean_id = d.clean_id and m.cleaner_id = d.cleaner_id
  where (m.claimed_at is null or m.claimed_at < now() - interval '5 minutes') -- not being sent right now
    and not (coalesce(m.tries, 0) >= 5 and m.pending is not distinct from d.details); -- given up on this one
$$;

create function private.job_mail_take(token text) returns table (clean_id uuid, cleaner_id uuid, seq int, kind text, details jsonb, host text, reply_to text, zone text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare ws uuid := private.sync_workspace(token);
begin
  -- Two senders at once wait for each other here.
  perform 1 from public.workspaces where id = ws for update;
  return query
    with due as (select * from private.job_mail_due(ws) limit 20),
    claimed as (
      insert into public.job_mail as m (clean_id, cleaner_id, workspace_id, pending, seq, tries, claimed_at)
        select d.clean_id, d.cleaner_id, ws, d.details, 1, 1, now() from due d
      on conflict (clean_id, cleaner_id) do update set seq = m.seq + 1, claimed_at = now(), pending = excluded.pending,
        tries = case when m.pending is not distinct from excluded.pending then m.tries + 1 else 1 end
      returning m.clean_id, m.cleaner_id, m.seq, m.told, m.pending)
    select c.clean_id, c.cleaner_id, c.seq,
      case when c.pending is null then 'off' when c.told is null then 'new' else 'changed' end,
      coalesce(c.pending, c.told), w.host_name, u.email::text, w.time_zone
    from claimed c join public.workspaces w on w.id = ws join auth.users u on u.id = w.owner_id;
end;
$$;

create function private.job_mail_sent(token text, clean uuid, cleaner uuid, seq int, problem text) returns void
language sql security definer set search_path = '' as $$
  update public.job_mail m set claimed_at = null, error = left(problem, 300),
      told = case when problem = '' then m.pending else m.told end,
      -- the app's own sign-in being wrong isn't this email's fault, so it doesn't count
      tries = case when problem in ('', 'Email sign-in failed') then 0 else m.tries end,
      sent_at = case when problem = '' then now() else m.sent_at end
    where m.workspace_id = private.sync_workspace(token) and m.clean_id = clean and m.cleaner_id = cleaner
      and m.seq = job_mail_sent.seq and m.claimed_at is not null;
$$;
revoke all on function private.job_mail_due(uuid), private.job_mail_take(text), private.job_mail_sent(text, uuid, uuid, int, text) from public;
grant execute on function private.job_mail_take(text), private.job_mail_sent(text, uuid, uuid, int, text) to anon, authenticated;
create function public.job_mail_take(token text) returns table (clean_id uuid, cleaner_id uuid, seq int, kind text, details jsonb, host text, reply_to text, zone text)
language sql security invoker set search_path = '' as $$ select * from private.job_mail_take(token) $$;
create function public.job_mail_sent(token text, clean uuid, cleaner uuid, seq int, problem text) returns void
language sql security invoker set search_path = '' as $$ select private.job_mail_sent(token, clean, cleaner, seq, problem) $$;
revoke all on function public.job_mail_take(text), public.job_mail_sent(text, uuid, uuid, int, text) from public, anon, authenticated;
grant execute on function public.job_mail_take(text), public.job_mail_sent(text, uuid, uuid, int, text) to anon, authenticated;

-- The hourly timer now also wakes the app for hosts with an email waiting.
create or replace function private.start_sync(app_url text) returns int
language plpgsql set search_path = '' as $$
declare
  ws uuid;
  n int := 0;
begin
  for ws in
    select w.id from public.workspaces w
    where exists (select 1 from public.property_private v where v.workspace_id = w.id
        and (v.ical_airbnb <> '' or v.ical_booking <> '' or v.ical_stayz <> ''))
      or exists (select 1 from private.job_mail_due(w.id))
  loop
    perform net.http_post(
      url := app_url || '/api/sync',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-token', private.new_sync_token(ws)),
      timeout_milliseconds := 60000);
    n := n + 1;
  end loop;
  return n;
end;
$$;

notify pgrst, 'reload schema';

commit;
