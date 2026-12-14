# Pralnia DS3

A progressive web app for the laundry room of the DS3 dormitory at Gdańsk University of Technology.
About 230 residents use it every day: **https://pralnia-ds3.vercel.app**

## What it does

- **Washing machine schedule.** The dorm keeps its schedule in a Google Sheet. The app reads it every
  30 seconds and lets residents book hours, writing the room number into the sheet. Weekly
  limits (washes per person times the people in the room) are checked automatically.
- **Drying rack.** Residents tap "I'm hanging my laundry" after washing. The app counts how long it has
  been on the rack and who should collect it.
- **Reminders.** Push notifications before a booking, after it ("is your laundry on the rack yet?") and
  until the laundry is collected, with quiet hours and a message to the admins when it stays too long.
- **No accounts for residents.** A phone joins with a link shared in the dorm's group chat and picks
  its room. Admins log in with a one-time code sent by email.
- **Admin panel.** Rooms, invite links, phones (block or move to another room), sheet sync issues,
  bookings, reports of laundry left on the rack, and all reminder settings.
- Polish and English, light and dark theme, installable on Android and iPhone.

## Stack

- [Next.js 16](https://nextjs.org) (App Router, Server Actions, `cacheComponents`), TypeScript, hosted on Vercel
- [Supabase](https://supabase.com): Postgres with row level security on every table, Auth (email
  codes and anonymous sign-ins), Storage, Edge Functions (Deno), `pg_cron` and `pg_net`
- Google Sheets API through a service account
- Web Push (VAPID); Brevo for the few emails to admins
- Tests: Vitest, pgTAP and Playwright

## Running it locally

Requirements: Node 22 and Docker Desktop.

```bash
npm install
npm run db:start            # local Supabase in Docker
npm run setup:env           # .env.local with the local keys
npm run setup:push          # local VAPID keys
npm run setup:google-test   # a fake Google for the sheet and bookings
npm run setup:cron          # the local secret pg_cron sends to the Edge Functions
npm run db:stop && npm run db:start
npm run dev                 # http://localhost:3000
```

`npm run dev:sheet` serves a fake schedule sheet for manual testing. The seed creates a local admin
(`s000001@student.pg.edu.pl`, codes arrive in Mailpit at http://127.0.0.1:54324) and a join link for
phones: http://localhost:3000/dolacz/lokalny-link-do-testow

Tests: `npm test`, `npm run test:db`, `npm run test:e2e` (needs the local stack and `npm run dev`),
`npm run typecheck`, `npm run lint`, `npm run build`.

## Deploying it for another dorm

1. **Adapt it.** Admin addresses and the login email format are university specific: see
   `supabase/migrations/20261016130000_admin_email.sql` and the checks on `student.pg.edu.pl` in the
   migrations. The sheet parser (`supabase/functions/_shared/sheet.ts`) expects tabs named `P1`, `P2`, …
   with days in columns and hours in rows; adjust it to your sheet.
2. **Supabase.** Create a project, then `npx supabase link --project-ref <ref>` and `npx supabase db push`.
   - In Vault: `project_url` (`https://<ref>.supabase.co`) and `cron_secret` (a long random string).
   - Function secrets: `CRON_SECRET` (the same string), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
     `VAPID_SUBJECT`, `APP_URL`, `MAIL_PROVIDER`, `BREVO_API_KEY`, `MAIL_FROM` and
     `GOOGLE_SERVICE_ACCOUNT_KEY` (base64 of the service account JSON key).
   - `npx supabase functions deploy reminders sync-sheet purge-photos --no-verify-jwt` and
     `npx supabase functions deploy bookings`.
   - Auth: allow anonymous sign-ins, set your own SMTP server, then put your values into the
     `[remotes.production]` block of `supabase/config.toml` and run `npx supabase config push`.
3. **Google.** Create a service account in Google Cloud, enable the Sheets API and share the schedule
   sheet with the account as an editor.
4. **Vercel.** Import the repository and set `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` and `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.
5. **First run.** Log in as an admin at `/login` (nothing in the app links to it), paste the sheet link
   in the settings, add the rooms and create an invite link for the residents.

Keep secrets out of the repository: `.env*`, key files and the Supabase CLI token stay on your machine.
