-- Host Tracker: past bookings brought in from a file. Stays from one upload share a time, so it can be undone.

begin;
alter table public.bookings add column imported_at timestamptz;
create index on public.bookings (workspace_id, imported_at) where imported_at is not null;
notify pgrst, 'reload schema';
commit;
