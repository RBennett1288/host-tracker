# Host Tracker

A mobile-first web app for Australian short-stay hosts. Next.js on Vercel, with
Supabase (Sydney) for the database, email-code sign-in and photos.

## Where things are

- `app/demo.css`: styles copied from the approved demo. `app/app.css`: additions.
- `app/sign-in`, `app/setup`: sign-in and the setup pages.
- `app/page.tsx`: the all-properties dashboard. A home has no page of its own: its parts are at `/bookings?home=`, `/cleaning/home/[home]`, `/money?home=` and `/house?home=` (lists and keys). `app/p/[id]` only sends old links on to those.
- `app/actions.ts`: everything a host can save from those pages.
- `lib/`: bins, dates, setup checks and stay sums (`stays.ts`) shared by the browser and the server.
- `lib/ical.ts`, `lib/sync.ts`, `app/api/sync`: calendar imports (see below).
- `supabase/migrations/`: database files, run in number order in the Supabase SQL editor.
- `supabase/email-code.html`: the sign-in email, for both the "Confirm sign up" and "Magic link" templates.

## Rules to keep

- Every table has row-level security. Owner-only details (money, listing and
  calendar links, entry notes) live in their own tables, never in a table
  cleaners will be able to read.
- The app only uses the publishable key. Never add the secret key to a
  `NEXT_PUBLIC_` variable.

- Cleaners can't read any table. They only get what the functions in
  `0005_cleaners.sql` to `0008_team.sql` return: no guest names, booking dates, prices or notes.
- Calendar links are secret. Never log them, and only fetch from the sites listed
  in `lib/ical.ts`.

## Cleaners

A cleaner is a row in `cleaners`. The host sends the invite from their own email (dashboard,
"Invite your cleaners"); it links to `/sign-in?cleaner=1`. Signing in with the invited address
and tapping Accept links their login. Changing the address or removing the cleaner cuts them
off at once, and taking a property off them hands back its coming cleans.

- `app/jobs`: the cleaner's job board and job page. `app/Checklists.tsx`: lists shared with the host.
- Getting-in details are only returned on the day of a clean booked to that cleaner.
- Closing out (`close_job`) files a report, finishes the clean and marks the ticked items low on
  the restock list. Photos go in the private `clean-photos` bucket, which only the host can open.
- Each property starts with standard checklists (`start_checklists`). Ticks belong to one clean.

## Managers and emails

- The owner adds managers in Settings. A manager is a row in `managers`; accepting the invite (`/join`) links their login. `private.owns_workspace` says yes to the owner and to managers, so every table and photo rule covers both. Only the owner can add or remove managers, and nobody can change who owns a workspace.
- Someone may run several hosts' homes. `lib/workspace.ts` picks which one is on screen, and Settings can switch. Database functions take the workspace as an argument.
- Cleaners who have joined are emailed a calendar invite when they're given a clean, and told if it changes or is cancelled. `job_mail` holds what each cleaner was last told; `job_mail_due` compares that with who has each clean now. The app sends a few seconds after a host's change (`lib/tell.ts`), and the hourly timer catches the rest.
- To switch emails on, set `SMTP_USER` and `SMTP_PASSWORD` in Vercel (a Gmail address and an app password), then redeploy. For another provider also set `SMTP_HOST` and `SMTP_PORT`. Without them nothing is sent and nothing is lost: once on, cleaners hear about their coming jobs.

## Look, settings and reviews

- `app/Shell.tsx` is the frame and menu (top on a computer, bottom on a phone). `app/look.css` holds the look; `demo.css` is the original demo's layout with its colours changed.
- Country, currency, time zone and tax live on the workspace. "Today" always means the host's own today: `todayIn(zone)` in the app, `private.today(workspace)` in the database. Money goes through `lib/region.ts`.
- Closing out can include a guest check. `lib/review.ts` turns those ticks into a draft review. It only says what was ticked, and problems are left out unless the host chooses to mention them. Nothing is posted automatically.

## Messages to guests

- Messages are hidden for now: set `SHOW_MESSAGES` in `lib/features.ts` to true to bring them back.
- `/messages` lists what to send today, filled in for each guest. Nothing is ever sent by the app: the host copies a message, sends it in the booking site, and taps "I've sent it".
- `lib/messages.ts` fills in templates and works out what's due. Blanks show as `[address]` and block copying. If a booking's dates move, a message already sent is due again.
- "When they book" skips stays that were already in a calendar when it was first linked.
- `guest_info` holds what guests need for each home (address, getting in, Wi-Fi). Only the host and managers can read it. `message_log` records that a message was sent, not its words.

## Calendar imports

A timer in Supabase (`0003_hourly_import.sql`) calls `/api/sync` every hour, once per
host, with a token that opens only that host's calendars and lasts 10 minutes. The app
downloads each calendar and hands the stays to `sync_apply` in the database, which
matches them to existing bookings. The "Check now" button takes the same path.
If the app's address changes, schedule the timer again with the new one.

Booking.com lists taken nights, not guests: each night drops off the front as it passes, and back-to-back guests come as one block. So `sync_apply` only adds nights it doesn't already have, and `set_stay_dates` lets a host put a guest's real dates in, leaving the other nights as an entry of their own.

## Guest names from Gmail

Airbnb's calendar has no guest names, so `/gmail` connects the host's Gmail through a Google Apps Script we publish once (`google/README.md`, address in `GMAIL_CONNECT_URL`). Hosts who'd rather can paste a private copy into their own Google account.

- The script (`lib/gmailScript.ts`) has read-only Gmail access. Every hour it finds Airbnb's "Reservation confirmed - ... arrives ..." emails and posts their text to `/api/mail`.
- `lib/airbnbMail.ts` picks out the name, guests, pets and payout. The email itself isn't stored.
- The script's key is stored only as a hash. It can only fill blanks on that host's own Airbnb stays, matched by reservation code. If a stay's dates no longer match the email, the payout is left blank.
- Making a new helper turns the old one off.

## Running it

Copy `.env.example` to `.env.local`, fill it in, then `npm install` and `npm run dev`.
`npm test` runs the checks; the privacy test also needs a local Supabase (see
`tests/privacy.test.mjs`).

## Calendar links going out

`/calendars` gives each home a private link per booking site (`calendar_links`, made by the database).
`/calendar/<key>.ics` needs no sign-in; the key opens one home's taken dates and nothing else (`calendar_feed`).
A site's own stays are left out of its link, and hidden or cancelled stays are left out of all of them.
If a site sends our own blocks back, `lib/ical.ts` ignores them. If the database can't be reached the route
answers 503, never an empty calendar, because that would open up taken dates.

## Maintenance

- `upkeep_tasks` come round every so many months; `finish_upkeep` logs one as done and sets the next date, and `undo_upkeep` takes the last one back.
- `extra_jobs` are one-offs. Linked to a booking, the cost can be claimed: `todo`, `asked`, then `paid` or `refused`. Airbnb's 14 days after check-out is counted down on the Today page.
- The hourly timer emails the owner once per due date, a week before, between 7am and 8pm their time (`upkeep_mail_take`). A date typed in that's already within a week isn't emailed.
- `/setup` is only for a host's first visit. It asks short, mostly tap-to-answer questions (`app/setup/First.tsx`) and everything but a name can be skipped. Later changes are made under `/settings`, which has the full forms (`app/setup/Fields.tsx`) and saves one part at a time (`applyChange` in `lib/setup.ts`).
- The ready-made list is `STARTERS` in `lib/upkeep.ts`: job, months apart, and whether it starts ticked. First dates are spread out by `firstDue`.

## Money

- `lib/money.ts` puts together every amount that has moved: guest payouts, `money_items` (typed-in costs and other income), laundry, finished extra jobs, claims paid back and `mortgage_payments`. Laundry and extra jobs are counted from where they were typed in, so they aren't entered twice.
- Receipt photos are in the private `receipts` bucket, in a folder per workspace. They go when their cost, or its home, is deleted.
- Each home has its own mortgage (`property_private`). A payment goes towards one month and remembers what was owed then, so changing the amount can't reopen a paid month. In a single month's totals it counts in the month it's for; over a tax year, on the day it was paid.
- Tax years start on 1 July in Australia, 1 April in New Zealand and India, 6 April in the UK, 1 March in South Africa, and 1 January elsewhere (`periodDates`).

## Starting again

**Settings > Reset the app** (owner only) deletes the host's photos, then their workspace and everything under it, and makes an empty workspace in the same step (`0013_reset.sql`). A single home can't be removed from Settings, only hidden.

## Hiding a home

`properties.hidden` takes a home off the everyday pages (`loadBoard` returns `homes` without it and `allHomes` with it). Cleaners reach homes through the `private.cleaner_homes` view, which leaves hidden ones out, so their jobs go and booked cleans are emailed as off. Calendar imports and outgoing links keep running, and its past money still counts. At least one home always stays showing.

## Where a booking came from

`app/Site.tsx` shows the booking site's name in its colour, the same colours as the calendars. Not logos: Airbnb's trademark guidelines need written approval for those.

## Guest guide, reports and notifications

- **Guest guide** (`/guides`, `0015_guest_guide.sql`): each home has one private link, `/guide/<key>`, with no sign-in. `private.guide_data` hands over only the parts that are switched on; the door code is off to begin with. Photos stay in the private bucket: guests can open a guide's photos only when the request carries that guide's key (`app/guide/[key]/photo`). `{guest guide}` puts the link in a message.
- **Reports** (`/reports`, `lib/reports.ts`): counted by the nights guests stay, not the day money arrives.
- **Notifications** (`/notifications`, `0016_push.sql`, `lib/push.ts`, `public/sw.js`): the database queues them, the app sends them. To switch them on, set `PUSH_KEY` in Vercel to 32 random bytes (base64url), then store the fingerprint of the queue password, which is `sha256(sha256("host-tracker push queue:" + PUSH_KEY))` in lower-case hex, both steps over the hex text: `insert into private.push_secret (fingerprint) values ('…');`. Without the key nothing is sent. Changing the key means everyone turns notifications on again.

## Door codes

`0026_door_codes.sql`, `lib/door.ts`: each home has one code for everyone (`door_codes`, with a reminder to change it) or a new one for every stay (`bookings.door_code`, made by a trigger). The app can't reach a lock, so Today reminds the host to set it. Cleaners see the code on the day only. The guest guide is one link for every guest, so a stay's own code never goes on it.

## Past bookings from a file

`/bookings/import` reads a CSV, `.xlsx`, `.xls` or HTML-table export in the browser (`lib/sheet.ts`; the file itself isn't uploaded), finds the columns by their headings (`lib/pastStays.ts`, with a picker when that fails), and shows what will be added. The server compares again before saving, so the same file twice adds nothing. Only finished stays are added; ones already here only get blank details filled in. Stays from one upload share `bookings.imported_at` (`0017_past_bookings.sql`), which is what Undo removes.

## The cleaner's workflow

`0018_cleaner_flow.sql`. A cleaner confirms a clean they're given or hands it back (`confirm_job`; a new date or cleaner clears it). Hosts describe each home at `/cleaning/guide/[home]`: notes, and rooms with photos, an instruction list and a "needs a photo" tick (`clean_guides`, `clean_rooms`; photos in `property-photos/<workspace>/rooms/`, readable by the booked cleaner through `private.room_shows`). `close_job` refuses a report that's missing a photo the host asked for. The hourly timer runs `private.clean_alerts()`: a reminder on the morning, and one alert to host and cleaner 24 hours after the clean should have finished with no report, by notification and email. "I don't need it" sets `cleans.report_off`.

Hosts build each home's report at `/cleaning/report/[home]` (`0024_clean_report.sql`): which parts to ask (`report_forms`, no row means all of them), their own questions (`report_questions`), rooms that need a photo, and the restock list. The preview there is the cleaner's own form with sending switched off. Answers are kept in `closeouts.answers` with the question's wording, and `close_job` refuses a report that's missing one that must be answered.

## View as

"View as" at the top of every host page shows the app the way one of your cleaners sees it, for hosts and their managers only. It is look only: the pages live under `/view`, every button is switched off, and the database functions behind them (`view_home`, `view_job`, `view_pay`) only read. A cleaner's work for other hosts never shows.

## Paying cleaners

`0019_cleaner_pay.sql`. At `/jobs/pay` a cleaner keeps their payment details (`cleaner_details`, one row per host they clean for) and sends invoices (`cleaner_invoices`, with a photo or PDF in the private `invoices` bucket under `<workspace>/<cleaner>/`). They only reach their own, through functions. At `/cleaning/pay` the host sees both, and marks an invoice paid (`pay_invoice`), which adds a Cleaning cost per home to `money_items`, or sends it back with a reason. No money moves through the app. A clean on an invoice leaves "Cleaners to pay" in Money, so it can't be counted twice. Changing bank details notifies the host, and shows a warning for 60 days. A cleaner whose email is changed loses the saved details.

## Privacy policy

`app/privacy/page.tsx`, open to everyone and linked from sign-in and the bottom of Settings. When the app starts keeping something new or uses a new provider, change the words and the date there.

## The app's own subscription (test mode)

`/settings/subscription` lets a host pick a plan, see dates, amounts and receipts, change card and cancel. Payment pages are Stripe's.

- Set `STRIPE_TEST_KEY` in Vercel to a Stripe test secret key, then redeploy. A real-money key is refused (`lib/plan.ts`). It also needs `PUSH_KEY`.
- Only people in `private.billing_testers` see the page. Prices and trial length in `lib/plan.ts` are placeholders.
- `private.billing` only links a person to their Stripe customer. The rest is read from Stripe on each visit, so there are no webhooks to set up.
- A missed payment shows a reminder. Nothing is switched off.
- Before real payments: decide prices, add Stripe to the privacy policy, publish paid terms, allow a live key, cancel the subscription when an account is closed, and add payments to the host's costs.

## Cancellations

- `/settings/cancellation` holds one policy per host (`cancel_policies`, hosts and managers only): their rules for direct bookings, and which policy they've picked on Airbnb. `lib/cancel.ts` works out what they'd keep. For Airbnb that's only an estimate, which the host confirms.
- `bookings.kept` is what the host keeps from a cancelled stay; null means they haven't said. `worth()` in `lib/stays.ts` is the amount every money figure uses. It counts as income only once ticked as paid.
- Calendar stays are cancelled by the hourly check. Typed-in ones have a "Guest cancelled" button. Either way the clean goes and the cleaner is told. If a stay comes back, `undo_kept` clears the fee and its paid tick.
