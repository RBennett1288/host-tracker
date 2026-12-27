-- Host Tracker: messages to guests. Templates the host writes once, what each home's
-- guests need to know, and which messages have been sent. Host and managers only:
-- the getting-in details here are for guests, so cleaners never see this.

begin;

create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 60),
  body text not null check (length(btrim(body)) between 1 and 3000),
  -- when it's due: so many days from booking, check-in or check-out. "ask" = only when picked.
  event text not null check (event in ('booked', 'checkin', 'checkout', 'ask')),
  days int not null default 0,
  position int not null default 1000,
  created_at timestamptz not null default now(), -- "when they book" only covers bookings made after this
  check (case event when 'checkin' then days between -30 and 14 when 'checkout' then days between -14 and 7 else days = 0 end),
  unique (workspace_id, id)
);

create table public.guest_info (
  property_id uuid primary key,
  workspace_id uuid not null,
  address text not null default '' check (length(address) <= 200),
  getting_in text not null default '' check (length(getting_in) <= 1000),
  wifi_name text not null default '' check (length(wifi_name) <= 80),
  wifi_password text not null default '' check (length(wifi_password) <= 80),
  parking text not null default '' check (length(parking) <= 500),
  good_to_know text not null default '' check (length(good_to_know) <= 1000),
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.guest_info (workspace_id, property_id);

-- Sent, or skipped. The words themselves aren't kept.
create table public.message_log (
  booking_id uuid not null,
  template_id uuid not null,
  workspace_id uuid not null,
  for_date date not null, -- the date it was about; if the booking moves, it's due again
  skipped boolean not null default false,
  sent_at timestamptz not null default now(),
  primary key (booking_id, template_id),
  foreign key (workspace_id, booking_id) references public.bookings (workspace_id, id) on delete cascade,
  foreign key (workspace_id, template_id) references public.message_templates (workspace_id, id) on delete cascade
);
create index on public.message_log (workspace_id, booking_id);
create index on public.message_log (workspace_id, template_id);

alter table public.message_templates enable row level security;
alter table public.guest_info enable row level security;
alter table public.message_log enable row level security;
create policy "owner only" on public.message_templates for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
create policy "owner only" on public.guest_info for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
create policy "owner only" on public.message_log for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
revoke all on public.message_templates, public.guest_info, public.message_log from anon, authenticated;
grant select, insert, update, delete on public.message_templates, public.guest_info, public.message_log to authenticated;

-- Everyone starts with these, and can change or delete them.
create function private.starter_messages(ws uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.message_templates (workspace_id, title, event, days, position, body)
  select ws, x.* from (values
    ('Thanks for booking', 'booked', 0, 100, E'Hi {first name},\n\nThanks for booking {home}! We''re looking forward to having you from {check-in date} to {check-out date}.\n\nI''ll send your check-in details a couple of days before you arrive. Any questions before then, just message me here.\n\n{your name}'),
    ('Check-in details', 'checkin', -2, 200, E'Hi {first name},\n\nNot long now! Here''s everything you need for {home}.\n\nCheck-in: {check-in date}, from {check-in time}\nAddress: {address}\nGetting in: {getting in}\nWi-Fi: {wifi name}\nPassword: {wifi password}\n\nSafe travels, and message me if you get stuck.\n\n{your name}'),
    ('First morning hello', 'checkin', 1, 300, E'Hi {first name},\n\nHope you''ve settled in well at {home}. Is there anything you need, or anything that isn''t quite right? Let me know and I''ll sort it out.\n\n{your name}'),
    ('Check-out reminder', 'checkout', -1, 400, E'Hi {first name},\n\nJust a reminder that check-out is {check-out time} on {check-out date}.\n\nBefore you go, please pop your dishes in the dishwasher, take out the rubbish and lock up behind you.\n\nThanks for staying!\n\n{your name}'),
    ('Thanks for staying', 'checkout', 1, 500, E'Hi {first name},\n\nThanks for staying at {home}. If you have a minute, we''d really appreciate an honest review.\n\nHope to see you again!\n\n{your name}'),
    ('Wi-Fi', 'ask', 0, 600, E'Hi {first name},\n\nThe Wi-Fi is {wifi name} and the password is {wifi password}.\n\n{your name}'),
    ('Early check-in', 'ask', 0, 700, E'Hi {first name},\n\nThanks for asking. Check-in is from {check-in time}, so there''s time to get {home} ready for you. If it''s ready sooner I''ll message you.\n\n{your name}'),
    ('Late check-out', 'ask', 0, 800, E'Hi {first name},\n\nThanks for asking. Check-out is {check-out time}. I''ll check whether we can stretch that and let you know.\n\n{your name}'),
    ('Parking', 'ask', 0, 900, E'Hi {first name},\n\nHere''s where to park at {home}: {parking}\n\n{your name}')
  ) as x (title, event, days, position, body);
$$;
create function private.start_messages() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.starter_messages(new.id);
  return null;
end;
$$;
revoke all on function private.starter_messages(uuid), private.start_messages() from public;
create trigger start_messages after insert on public.workspaces
  for each row execute function private.start_messages();
select private.starter_messages(id) from public.workspaces;

notify pgrst, 'reload schema';
commit;
