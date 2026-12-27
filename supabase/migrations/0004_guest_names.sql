-- Host Tracker, step 2b: guest names from Airbnb's confirmation emails.
-- A small script in the host's own Google account reads those emails and sends them
-- to the app with a private key. The key opens one thing only: filling in blanks on
-- that host's own Airbnb stays. It can't read anything back.

begin;

create table private.mail_keys (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  hash bytea not null unique,
  created_at timestamptz not null default now(),
  seen_at timestamptz -- last time the script checked in
);
alter table private.mail_keys enable row level security;
revoke all on private.mail_keys from public, anon, authenticated;

-- A new key replaces the old one, so an old script stops working.
create function private.mail_key() returns text
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  key text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  select id into ws from public.workspaces where owner_id = auth.uid();
  if ws is null then raise exception 'No workspace for this login'; end if;
  insert into private.mail_keys (workspace_id, hash) values (ws, sha256(convert_to(key, 'UTF8')))
    on conflict (workspace_id) do update set hash = excluded.hash, created_at = now(), seen_at = null;
  return key;
end;
$$;

create function private.mail_status() returns table (created_at timestamptz, seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select k.created_at, k.seen_at from private.mail_keys k
  join public.workspaces w on w.id = k.workspace_id where w.owner_id = auth.uid();
$$;

-- items: [{ ref, name, guests, payout, pet, in_md, out_md }], dates as MM-DD.
-- Returns how many stays had something filled in.
create function private.mail_fill(key text, items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  n int;
begin
  update private.mail_keys set seen_at = now()
    where hash = sha256(convert_to(key, 'UTF8')) returning workspace_id into ws;
  if ws is null then raise exception 'Unknown key' using errcode = '28000'; end if;
  if jsonb_array_length(items) > 100 then raise exception 'Too many'; end if;

  with x as (
    select distinct on (i.ref) i.* from jsonb_to_recordset(items)
      as i (ref text, name text, guests int, payout numeric(10,2), pet boolean, in_md text, out_md text)
    where i.ref <> ''
  ), new as (
    select b.id,
      case when b.guest_name = '' then left(coalesce(x.name, ''), 120) else b.guest_name end as guest_name,
      coalesce(b.guests, x.guests) as guests,
      -- pets only come along with the first fill, so a host can untick them
      b.dog or (b.guests is null and coalesce(x.pet, false)) as dog,
      -- if the dates have changed since the email, so has the payout
      coalesce(b.payout, case when to_char(b.checkin, 'MM-DD') = x.in_md
        and to_char(b.checkout, 'MM-DD') = x.out_md then x.payout end) as payout
    from public.bookings b join x on x.ref = b.ref
    where b.workspace_id = ws and b.source = 'airbnb'
  )
  update public.bookings b
    set guest_name = new.guest_name, guests = new.guests, dog = new.dog, payout = new.payout
    from new where b.id = new.id
      and (b.guest_name, b.guests, b.dog, b.payout) is distinct from (new.guest_name, new.guests, new.dog, new.payout);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function private.mail_key(), private.mail_status(), private.mail_fill(text, jsonb) from public;
grant execute on function private.mail_key(), private.mail_status() to authenticated;
grant execute on function private.mail_fill(text, jsonb) to anon, authenticated;

create function public.mail_key() returns text
language sql security invoker set search_path = '' as $$ select private.mail_key() $$;
create function public.mail_status() returns table (created_at timestamptz, seen_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.mail_status() $$;
create function public.mail_fill(key text, items jsonb) returns int
language sql security invoker set search_path = '' as $$ select private.mail_fill(key, items) $$;
revoke all on function public.mail_key(), public.mail_status(), public.mail_fill(text, jsonb) from public, anon, authenticated;
grant execute on function public.mail_key(), public.mail_status() to authenticated;
grant execute on function public.mail_fill(text, jsonb) to anon, authenticated;

commit;
