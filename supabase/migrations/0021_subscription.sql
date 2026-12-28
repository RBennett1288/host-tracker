-- Host Tracker: which Stripe customer each host is. Everything else about a subscription (plan,
-- dates, amounts, cards, receipts) stays with Stripe and is read from there each time.
-- It belongs to the person, not their homes, so resetting the app doesn't lose track of it.

begin;

create table private.billing (
  user_id uuid primary key references auth.users (id) on delete cascade,
  customer text not null unique check (customer ~ '^cus_[A-Za-z0-9_]{1,60}$'),
  updated_at timestamptz not null default now()
);
-- While it's being tried out, only these people see the page.
create table private.billing_testers (user_id uuid primary key references auth.users (id) on delete cascade);
alter table private.billing enable row level security;
alter table private.billing_testers enable row level security;
revoke all on private.billing, private.billing_testers from public, anon, authenticated;

create function private.my_billing() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('open', exists (select 1 from private.billing_testers t where t.user_id = auth.uid()),
    'customer', (select b.customer from private.billing b where b.user_id = auth.uid()));
$$;
-- Needs the app's own password as well as the person's sign-in. Otherwise someone could name
-- another host's customer and see their payments.
create function private.save_billing(secret text, customer text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.push_app(secret);
  if auth.uid() is null or not exists (select 1 from private.billing_testers t where t.user_id = auth.uid()) then
    raise exception 'no' using errcode = '42501';
  end if;
  insert into private.billing (user_id, customer) values (auth.uid(), save_billing.customer)
    on conflict (user_id) do update set customer = excluded.customer, updated_at = now();
end;
$$;

create function public.my_billing() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.my_billing() $$;
create function public.save_billing(secret text, customer text) returns void
language sql security invoker set search_path = '' as $$ select private.save_billing(secret, customer) $$;

revoke all on function private.my_billing(), private.save_billing(text, text), public.my_billing(), public.save_billing(text, text) from public, anon, authenticated;
grant execute on function private.my_billing(), private.save_billing(text, text), public.my_billing(), public.save_billing(text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
