-- Host Tracker: each host's own cancellation policy, and what they keep when a guest cancels.

begin;

-- One per host. rules is [{"days": 14, "refund": 100}, ...]: cancel this many days or more
-- before check-in, get this much back. Hosts and managers only; cleaners never see it.
create table public.cancel_policies (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  rules jsonb not null check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) between 1 and 6),
  clean_back boolean not null default true, -- the cleaning fee always goes back
  note text not null default '' check (length(note) <= 1000),
  -- which of Airbnb's own policies the host has picked there, to estimate what Airbnb will pay
  airbnb text not null default '' check (airbnb in ('', 'flexible', 'moderate', 'limited', 'firm')),
  airbnb_long text not null default '' check (airbnb_long in ('', 'firm_long', 'strict_long'))
);
alter table public.cancel_policies enable row level security;
create policy "hosts and managers" on public.cancel_policies for all to authenticated
  using (private.owns_workspace(workspace_id)) with check (private.owns_workspace(workspace_id));
revoke all on public.cancel_policies from anon, authenticated;
grant select, insert, update, delete on public.cancel_policies to authenticated;

-- What the host keeps from a cancelled stay. Blank means they haven't said.
alter table public.bookings add column kept numeric(10,2) check (kept >= 0),
  add constraint kept_when_cancelled check (kept is null or cancelled_at is not null);

-- A stay that comes back is a normal stay again. Its payout needs ticking afresh,
-- as the tick may have been for the cancellation fee.
create function private.undo_kept() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.kept is not null then new.paid_on := null; end if;
  new.kept := null;
  return new;
end;
$$;
revoke all on function private.undo_kept() from public;
create trigger undo_kept before update of cancelled_at on public.bookings for each row
  when (old.cancelled_at is not null and new.cancelled_at is null) execute function private.undo_kept();

commit;
