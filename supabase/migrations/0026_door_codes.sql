-- Door codes: one for everyone, changed when the host likes, or a new one for every stay.
begin;

create table public.door_codes (
  property_id uuid primary key,
  workspace_id uuid not null,
  every_stay boolean not null default false,
  code text not null default '' check (length(code) <= 20), -- the one code
  changed_on date not null default current_date,
  remind_months int not null default 0 check (remind_months in (0, 3, 6, 12)),
  digits int not null default 4 check (digits between 4 and 6), -- of the codes we make up
  cleaner_changes boolean not null default false, -- ask the cleaner to put the next guest's code on
  foreign key (workspace_id, property_id) references public.properties (workspace_id, id) on delete cascade
);
create index on public.door_codes (workspace_id, property_id);
alter table public.door_codes enable row level security;
create policy "owner only" on public.door_codes for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
revoke all on public.door_codes from anon, authenticated;
grant select, insert, update, delete on public.door_codes to authenticated;

alter table public.bookings add column door_code text not null default '' check (length(door_code) <= 20);
alter table public.bookings add column door_set_at timestamptz; -- when the host put it on the lock

-- A random code nobody else coming up has, and not one people guess first.
create function private.make_code(prop uuid, digits int) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare c text;
begin
  for i in 1..200 loop
    c := lpad((('x' || left(replace(gen_random_uuid()::text, '-', ''), 8))::bit(32)::bigint % (10 ^ digits)::bigint)::text, digits, '0');
    exit when c !~ '^(.)\1+$' and position(c in '01234567890') = 0 and position(c in '9876543210') = 0
      and not exists (select 1 from public.bookings b where b.property_id = prop and b.door_code = c and b.checkout >= current_date - 60)
      and not exists (select 1 from public.door_codes d where d.property_id = prop and d.code = c);
  end loop;
  return c;
end;
$$;

create function private.give_code() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if new.door_code = '' and new.checkout >= private.today(new.workspace_id) then
    select d.digits into n from public.door_codes d where d.property_id = new.property_id and d.every_stay;
    if found then new.door_code := private.make_code(new.property_id, n); end if;
  end if;
  return new;
end;
$$;
create trigger give_code before insert on public.bookings for each row execute function private.give_code();

create function private.code_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.code <> old.code then new.changed_on := private.today(new.workspace_id); end if;
  return new;
end;
$$;
create trigger code_changed before insert or update on public.door_codes for each row execute function private.code_changed();

-- Switching to a code for every stay gives everyone coming one. Whoever is already in keeps the code they were told.
create function private.hand_out_codes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b record; t date := private.today(new.workspace_id);
begin
  if not new.every_stay then return null; end if;
  for b in select id, checkin from public.bookings where property_id = new.property_id and door_code = '' and checkout >= t loop
    if b.checkin >= t then
      update public.bookings set door_code = private.make_code(new.property_id, new.digits) where id = b.id;
    elsif new.code <> '' then
      update public.bookings set door_code = new.code, door_set_at = now() where id = b.id;
    end if;
  end loop;
  return null;
end;
$$;
create trigger hand_out_codes after insert or update on public.door_codes for each row execute function private.hand_out_codes();

-- What a cleaner needs on the day: the code on the door now, and the next one if the host asks them to change it.
create function private.door_words(booking uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare d public.door_codes; b public.bookings; n public.bookings;
begin
  select * into b from public.bookings where id = booking;
  select * into d from public.door_codes where property_id = b.property_id;
  if d.property_id is null then return null; end if;
  if not d.every_stay then return 'Door code: ' || nullif(d.code, ''); end if;
  select * into n from public.bookings x where x.property_id = b.property_id and x.id <> b.id and x.cancelled_at is null and not x.hidden
    and x.checkin between b.checkout and b.checkout + 2 order by x.checkin limit 1;
  if n.door_set_at is not null and n.door_code <> '' then return 'Door code: ' || n.door_code; end if;
  return nullif(concat_ws(E'\n', 'Door code: ' || nullif(b.door_code, ''),
    case when d.cleaner_changes then 'When you finish, change it to ' || nullif(n.door_code, '') || ' for the next guest.' end), '');
end;
$$;

revoke all on function private.make_code(uuid, int), private.give_code(), private.code_changed(), private.hand_out_codes(), private.door_words(uuid) from public;

-- The two places a code is shown to someone other than the host.
do $$
declare body text; old text;
begin
  body := pg_get_functiondef('private.sheet_of(uuid)'::regprocedure);
  old := 'then v.entry_notes end';
  if position(old in body) = 0 then raise exception 'sheet_of has changed'; end if;
  execute replace(body, old, $x$then nullif(concat_ws(E'\n', nullif(v.entry_notes, ''), private.door_words(c.booking_id)), '') end$x$);

  body := pg_get_functiondef('private.guide_data(uuid)'::regprocedure);
  old := $x$then coalesce(i.getting_in, '') else$x$;
  if position(old in body) = 0 then raise exception 'guide_data has changed'; end if;
  -- Everyone opens the same link, so one guest's own code never goes on it.
  execute replace(body, old, $x$then concat_ws(E'\n', nullif(i.getting_in, ''), (select case when d.every_stay then 'Your host will send you your door code.'
      else 'Door code: ' || nullif(d.code, '') end from public.door_codes d where d.property_id = p.id)) else$x$);
end $$;

notify pgrst, 'reload schema';
commit;
