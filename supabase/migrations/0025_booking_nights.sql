-- Booking.com's calendar lists taken nights, not guests. Read it that way, and let hosts
-- put the real dates on a stay.
begin;

create or replace function private.sync_apply(token text, prop uuid, plat text, events jsonb, problem text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := private.sync_workspace(token);
  first_time boolean;
  seen uuid[] := '{}';
  e record;
  b public.bookings;
  open_on datemultirange; -- what Booking.com says is taken
  part daterange;
begin
  if not exists (select 1 from public.properties where id = prop and workspace_id = ws) then
    raise exception 'Not a property in this workspace';
  end if;
  insert into public.feeds (property_id, platform, workspace_id) values (prop, plat, ws)
    on conflict do nothing;
  -- Two checks at once wait for each other here.
  select ok_at is null into first_time from public.feeds
    where property_id = prop and platform = plat for update;

  if problem <> '' then
    update public.feeds set checked_at = now(), error = left(problem, 300)
      where property_id = prop and platform = plat;
    return;
  end if;
  if jsonb_array_length(events) > 1000 then raise exception 'Too many events'; end if;

  for e in
    select x.uid, x.ref, x.name, x.checkin, x.checkout, x.maybe
    from jsonb_to_recordset(events) as x (uid text, ref text, name text, checkin date, checkout date, maybe boolean)
    order by x.checkin
  loop
    -- Same stay as last time? By reservation code, then calendar id, then dates.
    b := null;
    select * into b from public.bookings t
      where t.property_id = prop and t.source = plat and t.id <> all (seen) and (
        (e.ref <> '' and t.ref = e.ref)
        or (e.uid <> '' and t.uid = e.uid and (t.ref = '' or e.ref = '' or t.ref = e.ref))
        or (t.checkin = e.checkin and t.checkout = e.checkout and t.cancelled_at is null
            and (t.ref = '' or e.ref = '' or t.ref = e.ref)))
      order by (e.ref <> '' and t.ref = e.ref) desc, (e.uid <> '' and t.uid = e.uid) desc
      limit 1;

    if e.maybe then
      -- Every night is already taken by a stay we know about: it's that stay's
      -- block copied across, not another guest.
      if daterange(e.checkin, e.checkout) <@ (
        select range_agg(daterange(t.checkin, t.checkout)) from public.bookings t
        where t.property_id = prop and t.source <> plat and t.cancelled_at is null and not t.hidden) then
        if b.id is not null then delete from public.bookings where id = b.id; end if;
        continue;
      end if;
      -- Booking.com shares taken nights, not guests: last night drops off the front every
      -- day, and guests back to back come as one block. So only nights we don't have yet
      -- are news, and stays we know keep their own dates.
      for part in select unnest(datemultirange(daterange(e.checkin, e.checkout)) - coalesce((
        select range_agg(daterange(t.checkin, t.checkout)) from public.bookings t
        where t.property_id = prop and t.source = plat and t.cancelled_at is null), '{}'))
      loop
        update public.bookings set cancelled_at = null, gone_at = null, acked_at = null, uid = e.uid
          where id = (select t.id from public.bookings t where t.property_id = prop and t.source = plat and t.cancelled_at is not null
            and t.checkin = lower(part) and t.checkout = upper(part) limit 1);
        if not found then
          insert into public.bookings (workspace_id, property_id, source, uid, ref, guest_name, checkin, checkout, acked_at)
            values (ws, prop, plat, e.uid, e.ref, e.name, lower(part), upper(part),
              case when first_time or upper(part) < private.today(ws) then now() end);
        end if;
      end loop;
      continue;
    elsif b.id is null then
      -- The host already typed this stay in: link it instead of doubling up.
      select * into b from public.bookings t
        where t.property_id = prop and t.source = 'manual' and t.cancelled_at is null
          and t.checkin = e.checkin and t.checkout = e.checkout limit 1;
    end if;

    if b.id is null then
      insert into public.bookings (workspace_id, property_id, source, uid, ref, guest_name, checkin, checkout, acked_at)
        values (ws, prop, plat, e.uid, e.ref, e.name, e.checkin, e.checkout,
          case when first_time or e.checkout < private.today(ws) then now() end)
        returning * into b;
    else
      update public.bookings set source = plat, uid = e.uid,
          ref = case when e.ref <> '' then e.ref else ref end,
          guest_name = case when guest_name = '' then e.name else guest_name end,
          checkin = e.checkin, checkout = e.checkout, gone_at = null,
          acked_at = case when cancelled_at is null then acked_at end, cancelled_at = null
        where id = b.id;
    end if;
    seen := seen || b.id;
  end loop;

  if plat = 'booking' then
    select coalesce(range_agg(daterange(x.checkin, x.checkout)), '{}') into open_on
      from jsonb_to_recordset(events) as x (checkin date, checkout date);
    for b in select * from public.bookings t where t.property_id = prop and t.source = plat and t.cancelled_at is null
      and t.checkout > private.today(ws) + 1
    loop
      part := daterange(greatest(b.checkin, private.today(ws) + 1), b.checkout);
      if part <@ open_on then
        update public.bookings set gone_at = null where id = b.id and gone_at is not null;
      elsif b.gone_at is null or b.gone_at >= now() - interval '50 minutes' then
        update public.bookings set gone_at = now() where id = b.id and gone_at is null;
      elsif not part && open_on then
        update public.bookings set cancelled_at = now(), acked_at = null where id = b.id and checkin > private.today(ws);
      else
        -- Some nights have opened up again: keep the first run that's still taken.
        select x into part from unnest(open_on * datemultirange(part)) x order by x limit 1;
        update public.bookings set gone_at = null, checkout = upper(part),
            checkin = case when checkin > private.today(ws) then lower(part) else checkin end
          where id = b.id and (checkin > private.today(ws) or lower(part) = private.today(ws) + 1);
      end if;
    end loop;
  else
    -- No longer listed. Calendars drop past stays by themselves, so only future ones
    -- count, and only once a second check (the next hourly one) agrees.
    update public.bookings set
        cancelled_at = case when gone_at < now() - interval '50 minutes' then now() end,
        acked_at = case when gone_at < now() - interval '50 minutes' then null else acked_at end,
        gone_at = coalesce(gone_at, now())
      where property_id = prop and source = plat and cancelled_at is null
        and checkin > private.today(ws) and id <> all (seen);
  end if;

  update public.feeds set checked_at = now(), ok_at = now(), error = ''
    where property_id = prop and platform = plat;
end;
$$;

-- Gives a Booking.com stay its real dates. Nights left over become an entry of their own, so
-- two guests who came across as one can be told apart. Returns what's wrong, or ''.
create function public.set_stay_dates(stay uuid, new_in date, new_out date) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  b public.bookings;
  now_on date;
  had datemultirange;
  spare uuid[];
  part daterange;
  who record;
  made uuid;
begin
  select * into b from public.bookings where id = stay and source = 'booking' and cancelled_at is null for update;
  if b.id is null then return 'gone'; end if;
  if new_out <= new_in or new_out - new_in > 400 then return 'dates'; end if;
  if (new_in, new_out) = (b.checkin, b.checkout) then return ''; end if;
  select (now() at time zone w.time_zone)::date into now_on from public.workspaces w where w.id = b.workspace_id;
  -- Nothing typed on them yet, so their nights can be shared out again.
  select array_agg(t.id) into spare from public.bookings t
    where t.property_id = b.property_id and t.source = 'booking' and t.id <> b.id and t.cancelled_at is null
      and t.guest_name = '' and t.guests is null and t.payout is null and t.notes = ''
      and daterange(t.checkin, t.checkout) && daterange(new_in, new_out);
  if exists (select 1 from public.bookings t where t.property_id = b.property_id and t.id <> b.id and t.cancelled_at is null
      and not t.hidden and t.id <> all (coalesce(spare, '{}')) and daterange(t.checkin, t.checkout) && daterange(new_in, new_out)) then
    return 'clash';
  end if;
  select range_agg(daterange(t.checkin, t.checkout)) into had from public.bookings t where t.id = b.id or t.id = any (spare);
  if new_out > now_on and not daterange(greatest(new_in, now_on), new_out) <@ had then return 'open'; end if;

  select c.host_cleans, c.cleaner_id, c.clean_date into who from public.cleans c where c.booking_id = b.id;
  delete from public.bookings where id = any (spare);
  update public.bookings set checkin = new_in, checkout = new_out, gone_at = null where id = b.id;
  for part in select unnest(had - datemultirange(daterange(new_in, new_out))) loop
    continue when upper(part) <= now_on;
    insert into public.bookings (workspace_id, property_id, source, uid, checkin, checkout, acked_at)
      values (b.workspace_id, b.property_id, 'booking', b.uid, lower(part), upper(part), now()) returning id into made;
    -- Whoever was cleaning on that day still is.
    if who.clean_date = upper(part) then
      update public.cleans set host_cleans = who.host_cleans, cleaner_id = who.cleaner_id where booking_id = made;
    end if;
  end loop;
  return '';
end;
$$;
revoke all on function public.set_stay_dates(uuid, date, date) from public, anon, authenticated;
grant execute on function public.set_stay_dates(uuid, date, date) to authenticated;

-- The copies made each night from the same Booking.com block. Only ones nobody has touched.
delete from public.bookings x
where x.source = 'booking' and x.cancelled_at is null and not x.hidden
  and x.guest_name = '' and x.guests is null and x.payout is null and x.paid_on is null and x.notes = ''
  and exists (select 1 from public.bookings y where y.property_id = x.property_id and y.source = 'booking' and y.cancelled_at is null
    and y.checkin < x.checkin and y.checkout = x.checkout and y.created_at < x.created_at)
  and not exists (select 1 from public.cleans c where c.booking_id = x.id and (c.cleaner_id is not null or c.host_cleans))
  and not exists (select 1 from public.guest_reviews g where g.booking_id = x.id)
  and not exists (select 1 from public.message_log l where l.booking_id = x.id)
  and not exists (select 1 from public.extra_jobs j where j.booking_id = x.id);

notify pgrst, 'reload schema';
commit;
