# Host Tracker

A mobile-first web app for Australian short-stay hosts. Next.js on Vercel, with
Supabase (Sydney) for the database, email-code sign-in and photos.

## Where things are

- `app/demo.css`: styles copied from the approved demo. `app/app.css`: additions.
- `app/sign-in`, `app/setup`: sign-in and the setup pages.
- `app/page.tsx`: the all-properties dashboard. `app/p/[id]`: one property's five tabs.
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

- `cleans` will be readable by cleaners from step 3, so it must never hold guest
  names, prices or notes. Those stay in `bookings`.
- Calendar links are secret. Never log them, and only fetch from the sites listed
  in `lib/ical.ts`.

## Calendar imports

A timer in Supabase (`0003_hourly_import.sql`) calls `/api/sync` every hour, once per
host, with a token that opens only that host's calendars and lasts 10 minutes. The app
downloads each calendar and hands the stays to `sync_apply` in the database, which
matches them to existing bookings. The "Check now" button takes the same path.
If the app's address changes, schedule the timer again with the new one.

## Running it

Copy `.env.example` to `.env.local`, fill it in, then `npm install` and `npm run dev`.
`npm test` runs the checks; the privacy test also needs a local Supabase (see
`tests/privacy.test.mjs`).
