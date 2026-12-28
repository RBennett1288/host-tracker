-- Host Tracker: a home can be hidden without deleting anything. The app leaves it out of
-- the everyday pages. Its calendars keep running both ways, so nothing gets double-booked.

alter table public.properties add column hidden boolean not null default false;

-- Which homes each cleaner can see. Everything cleaners reach goes through this now, so a
-- hidden home's jobs disappear for them, and a clean they were booked for is emailed as off.
create view private.cleaner_homes as
  select cp.* from public.cleaner_properties cp join public.properties p on p.id = cp.property_id where not p.hidden;
revoke all on private.cleaner_homes from public, anon, authenticated;

do $$
declare
  f record;
  body text;
begin
  for f in select * from (values
    ('private.my_job(uuid)', 1), ('private.set_availability(uuid, boolean)', 1),
    ('private.cleaner_home()', 2), ('private.job_mail_due(uuid)', 2)) x (fn, n)
  loop
    body := pg_get_functiondef(f.fn::regprocedure);
    if (length(body) - length(replace(body, 'public.cleaner_properties cp', ''))) / length('public.cleaner_properties cp') <> f.n then
      raise exception '%: check cleaner_properties', f.fn;
    end if;
    body := replace(body, 'public.cleaner_properties cp', 'private.cleaner_homes cp');
    if f.fn like '%job_mail_due%' then
      if position('(m.told->>''end'')::timestamptz > now()' in body) = 0 then raise exception 'job_mail_due: check the end time'; end if;
      -- A clean that's already finished is never called off.
      body := replace(body, '(m.told->>''end'')::timestamptz > now()', '(m.told->>''end'')::timestamptz > now()
        and not exists (select 1 from public.cleans d where d.id = m.clean_id and d.done_at is not null)');
    end if;
    execute body;
  end loop;

  body := pg_get_functiondef('private.upkeep_mail_due(uuid)'::regprocedure);
  if position('and t.remind and t.due_on' in body) = 0 then raise exception 'upkeep_mail_due: check remind'; end if;
  execute replace(body, 'and t.remind and t.due_on', 'and t.remind
    and not exists (select 1 from public.properties p where p.id = t.property_id and p.hidden)
    and t.due_on');
end $$;

notify pgrst, 'reload schema';
