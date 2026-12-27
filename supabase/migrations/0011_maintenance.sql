-- Host Tracker, step 5: maintenance that comes round every few months, and extra
-- jobs, which can be claimed from a guest. Hosts and managers only; cleaners never see it.

begin;

create table public.upkeep_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 80),
  every_months int not null check (every_months between 1 and 120),
  due_on date not null,
  who text not null default '' check (length(who) <= 80),   -- the person they call
  phone text not null default '' check (length(phone) <= 30),
  notes text not null default '' check (length(notes) <= 1000),
  remind boolean not null default true, -- email a week before
  created_at timestamptz not null default now(),
  -- Which due date they've been emailed about, and the one being sent now.
  reminded_for date,
  mail_pending date,
  mail_tried_at timestamptz,
  unique (workspace_id, id),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.upkeep_tasks (workspace_id, property_id);

create table public.upkeep_log (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  task_id uuid not null,
  done_on date not null,
  was_due date, -- so a slip can be undone
  created_at timestamptz not null default now(),
  foreign key (workspace_id, task_id) references public.upkeep_tasks (workspace_id, id) on delete cascade
);
create index on public.upkeep_log (workspace_id, task_id);

create table public.extra_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  property_id uuid not null,
  booking_id uuid, -- the guest it's down to, if any
  title text not null check (length(btrim(title)) between 1 and 120),
  notes text not null default '' check (length(notes) <= 1000),
  logged_on date not null,
  done_on date,
  cost numeric(10,2) check (cost >= 0),
  claim text not null default 'none' check (claim in ('none', 'todo', 'asked', 'paid', 'refused')),
  claim_amount numeric(10,2) check (claim_amount >= 0),
  claim_got numeric(10,2) check (claim_got >= 0),
  claim_on date, -- when they asked, or heard back
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade,
  foreign key (workspace_id, booking_id) references public.bookings (workspace_id, id) on delete set null (booking_id)
);
create index on public.extra_jobs (workspace_id, property_id);
create index on public.extra_jobs (workspace_id, booking_id);

do $$
declare t text;
begin
  foreach t in array array['upkeep_tasks', 'upkeep_log', 'extra_jobs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select, delete on public.upkeep_tasks to authenticated;
grant insert (id, workspace_id, property_id, title, every_months, due_on, who, phone, notes, remind) on public.upkeep_tasks to authenticated;
grant update (property_id, title, every_months, due_on, who, phone, notes, remind) on public.upkeep_tasks to authenticated;
grant select, insert, delete on public.upkeep_log to authenticated;
grant select, insert, update, delete on public.extra_jobs to authenticated;

-- Done: write it down and work out the next date, both or neither.
create function public.finish_upkeep(task uuid, done date) returns date
language plpgsql security invoker set search_path = '' as $$
declare t public.upkeep_tasks; upcoming date;
begin
  select * into t from public.upkeep_tasks where id = task for update;
  if t.id is null then raise exception 'No such task'; end if;
  upcoming := (done + make_interval(months => t.every_months))::date;
  insert into public.upkeep_log (workspace_id, task_id, done_on, was_due) values (t.workspace_id, t.id, done, t.due_on);
  update public.upkeep_tasks set due_on = upcoming where id = t.id;
  return upcoming;
end;
$$;
-- Takes back the last "Done".
create function public.undo_upkeep(task uuid) returns date
language plpgsql security invoker set search_path = '' as $$
declare l public.upkeep_log;
begin
  perform 1 from public.upkeep_tasks where id = task for update;
  select * into l from public.upkeep_log where task_id = task and was_due is not null order by created_at desc limit 1;
  if l.id is null then raise exception 'Nothing to undo'; end if;
  delete from public.upkeep_log where id = l.id;
  update public.upkeep_tasks set due_on = l.was_due where id = task;
  return l.was_due;
end;
$$;
revoke all on function public.finish_upkeep(uuid, date), public.undo_upkeep(uuid) from public, anon, authenticated;
grant execute on function public.finish_upkeep(uuid, date), public.undo_upkeep(uuid) to authenticated;

-- ------------------------------------------------------------ reminders

-- A date the host just typed that's already close needs no email: they know.
create function private.skip_near_reminder() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.due_on <= private.today(new.workspace_id) + 7 then new.reminded_for := new.due_on; end if;
  return new;
end;
$$;
create trigger skip_near_reminder before insert or update of due_on on public.upkeep_tasks
  for each row execute function private.skip_near_reminder();

-- Due within a week and not mentioned yet, in daytime hours where the host is.
create function private.upkeep_mail_due(ws uuid) returns setof public.upkeep_tasks
language sql stable security definer set search_path = '' as $$
  select t.* from public.upkeep_tasks t join public.workspaces w on w.id = t.workspace_id
  where t.workspace_id = ws and t.remind and t.due_on <= private.today(ws) + 7
    and t.reminded_for is distinct from t.due_on
    and (t.mail_tried_at is null or t.mail_tried_at < now() - interval '6 hours')
    and extract(hour from now() at time zone w.time_zone) between 7 and 19;
$$;

create function private.upkeep_mail_take(token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ws uuid := private.sync_workspace(token); ids uuid[];
begin
  perform 1 from public.workspaces where id = ws for update; -- two senders wait for each other
  select array_agg(id) into ids from private.upkeep_mail_due(ws);
  if ids is null then return null; end if;
  update public.upkeep_tasks set mail_tried_at = now(), mail_pending = due_on where id = any (ids);
  return (select jsonb_build_object('email', u.email, 'name', w.host_name, 'today', private.today(ws), 'tasks', (
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'home', p.name, 'due', t.due_on, 'who', t.who, 'phone', t.phone) order by t.due_on, t.title)
      from public.upkeep_tasks t join public.properties p on p.id = t.property_id where t.id = any (ids)))
    from public.workspaces w join auth.users u on u.id = w.owner_id where w.id = ws);
end;
$$;
create function private.upkeep_mail_sent(token text, ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  update public.upkeep_tasks set reminded_for = mail_pending, mail_tried_at = null
    where workspace_id = private.sync_workspace(token) and id = any (ids) and mail_pending is not null;
$$;
revoke all on function private.skip_near_reminder(), private.upkeep_mail_due(uuid), private.upkeep_mail_take(text), private.upkeep_mail_sent(text, uuid[]) from public;
grant execute on function private.upkeep_mail_take(text), private.upkeep_mail_sent(text, uuid[]) to anon, authenticated;
create function public.upkeep_mail_take(token text) returns jsonb
language sql security invoker set search_path = '' as $$ select private.upkeep_mail_take(token) $$;
create function public.upkeep_mail_sent(token text, ids uuid[]) returns void
language sql security invoker set search_path = '' as $$ select private.upkeep_mail_sent(token, ids) $$;
revoke all on function public.upkeep_mail_take(text), public.upkeep_mail_sent(text, uuid[]) from public, anon, authenticated;
grant execute on function public.upkeep_mail_take(text), public.upkeep_mail_sent(text, uuid[]) to anon, authenticated;

-- As in 0008, plus hosts with a reminder waiting.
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
      or exists (select 1 from private.upkeep_mail_due(w.id))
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
