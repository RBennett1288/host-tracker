# To do

Agreed with the host, not started yet.

## 1. Cancellation policy for each host

- [ ] A Settings page where each host writes their own rules, such as "14 or more days before check-in: full refund".
- [ ] Hosts and managers only. Cleaners never see it.
- [ ] Say clearly that Airbnb, Booking.com and Stayz apply their own policy, so these rules decide direct bookings.
- [ ] Maybe: offer the policy in guest messages and the guest guide.

## 2. When someone cancels

Works today, for stays that come from a calendar link:

- The stay is marked cancelled once two hourly checks agree (`sync_apply`), and its dates reopen on the other sites.
- The clean is removed (`keep_clean`). A cleaner who has joined gets an email with a calendar cancellation, and a phone notification if theirs are on.
- The host gets a "Booking cancelled" card, and a phone notification if theirs are on.
- The payout leaves expected income, unless it was already ticked as paid (`earns` in `lib/stays.ts`).

Missing:

- [ ] Record a cancellation fee: suggest the amount kept from the policy, let the host change it, and count it in Money only once ticked as paid.
- [ ] Handle a refund on a stay already ticked as paid. Today the full payout keeps counting.
- [ ] Mark a typed-in booking as cancelled. Today it can only be deleted (which does tell the cleaner).
- [ ] Undo the fee if the calendar brings the stay back.
