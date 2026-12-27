# Host Tracker

A mobile-first web app for Australian short-stay hosts. Next.js on Vercel, with
Supabase (Sydney) for the database, email-code sign-in and photos.

## Where things are

- `app/demo.css`: styles copied from the approved demo. `app/app.css`: additions.
- `app/sign-in`, `app/setup`: sign-in and the setup pages.
- `lib/`: bins, dates, and setup checks shared by the browser and the server.
- `supabase/migrations/`: database files, run in number order in the Supabase SQL editor.
- `supabase/email-code.html`: the sign-in email, for both the "Confirm sign up" and "Magic link" templates.

## Rules to keep

- Every table has row-level security. Owner-only details (money, listing and
  calendar links, entry notes) live in their own tables, never in a table
  cleaners will be able to read.
- The app only uses the publishable key. Never add the secret key to a
  `NEXT_PUBLIC_` variable.

## Running it

Copy `.env.example` to `.env.local`, fill it in, then `npm install` and `npm run dev`.
`npm test` runs the checks; the privacy test also needs a local Supabase (see
`tests/privacy.test.mjs`).
