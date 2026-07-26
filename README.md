# PawTaxi — Pet Taxi Booking Site

A booking website for a pet transport service. Clients pick a date + open time
slot, submit a request, and get a WhatsApp message the moment an admin
confirms it. Built to launch with **one vehicle** but modeled so you can add
more drivers and vehicles later without changing the database or code.

No build step required — it's plain HTML/CSS/JS using ES modules, so you can
open it locally or drop it on any static host (Netlify, Vercel, GitHub Pages,
Cloudflare Pages, or even a plain S3 bucket).

## What's included

```
index.html          Landing page + live booking widget
status.html          Client-facing "track my booking" lookup
admin.html            Dispatcher login + booking queue (confirm/decline)
css/                 tokens.css (design system), site.css, admin.css
js/                  supabase-client.js, booking.js, admin.js, icons.js
supabase/schema.sql            Full DB schema, RLS policies, RPCs, seed data
supabase/functions/send-whatsapp   Edge Function that sends the WhatsApp message
```

## 1. Create your Supabase project

1. Go to [supabase.com](https://supabase.com) → New project.
2. In the SQL Editor, paste the contents of `supabase/schema.sql` and run it.
   This creates all tables, enables row-level security, adds the two RPCs
   the site depends on (`get_open_slots`, `get_booking_status`), and seeds
   one driver + one vehicle with Mon–Sat 8am–6pm availability. Edit the seed
   values first if you want different starting details — or just run it and
   edit later from the **Table Editor**.
3. Project Settings → API → copy your **Project URL** and **anon public key**.

## 2. Connect the frontend

Open `js/supabase-client.js` and fill in:

```js
export const SUPABASE_URL = "https://xxxxx.supabase.co";
export const SUPABASE_ANON_KEY = "eyJ...";
```

That's it for the client — `index.html` and `status.html` will work as soon
as this is set.

## 3. Create your first admin (dispatcher) login

The admin dashboard uses Supabase Auth (email + password), gated by an
`admin_profiles` row — a login without a matching row can't see or touch
bookings, even if they somehow authenticate.

1. Supabase Dashboard → Authentication → Users → **Add user** (set an email
   and password, or invite yourself by email).
2. Copy that user's UID, then in the SQL Editor:
   ```sql
   insert into admin_profiles (id, full_name, role)
   values ('paste-the-user-uid-here', 'Your Name', 'admin');
   ```
3. Sign in at `admin.html` with that email/password.

Add more dispatchers the same way as the team grows.

## 4. Wire up WhatsApp

The site sends WhatsApp messages through Meta's official **WhatsApp Cloud
API** via a Supabase Edge Function (`supabase/functions/send-whatsapp`).

1. Set up a WhatsApp Business app in [Meta for Developers](https://developers.facebook.com/)
   and get a **phone number ID** + a permanent **access token** (Meta's
   quick-start guide walks through this — takes about 15 minutes).
2. Deploy the function:
   ```bash
   supabase functions deploy send-whatsapp
   supabase secrets set \
     WHATSAPP_TOKEN=your_meta_token \
     WHATSAPP_PHONE_NUMBER_ID=your_phone_number_id \
     SUPABASE_URL=https://xxxxx.supabase.co \
     SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
   ```
3. Done — when a dispatcher clicks **Confirm & notify** or **Decline** in the
   admin dashboard, it calls this function, which messages the client and
   logs the attempt to `notification_log`.

**Prefer Twilio's WhatsApp API instead?** Swap out the body of
`sendViaWhatsAppCloudApi()` in `index.ts` for a Twilio REST call — everything
else (the message copy, the logging, the trigger point) stays the same.

> Outside Meta's 24-hour "customer service window," WhatsApp requires
> pre-approved message templates rather than free-form text for the first
> contact. Submit the confirmation/decline copy in this function as templates
> in Meta Business Manager if you hit that restriction — a one-time approval.

## 5. Deploy

Any static host works. Simplest options:

- **Netlify / Vercel**: drag-and-drop the project folder, or connect the git repo.
- **GitHub Pages**: push to a repo, enable Pages on the `main` branch.

No environment variables needed at deploy time — the Supabase URL/key live in
`js/supabase-client.js` (the anon key is meant to be public; RLS is what
actually protects your data).

## Growing beyond one vehicle

The schema already supports it:

- Add rows to `drivers` and `vehicles` (Table Editor or SQL) — each vehicle
  gets its own `vehicle_availability` rows for working hours.
- The booking widget currently shows the single active vehicle. When you're
  ready for multiple, the natural next step is a vehicle-picker step before
  the date/time picker in `js/booking.js` (the `get_open_slots` RPC already
  takes a `vehicle_id`, so this is additive, not a rewrite).
- `bookings.driver_id` and `vehicle_id` are already separate columns, so you
  can reassign a driver to a booking without touching the vehicle record.

## Extra features already built in

- **Double-booking protection** — a database trigger rejects overlapping
  bookings on the same vehicle, even under concurrent requests.
- **Reference-code tracking** — clients never need an account; `status.html`
  looks up a booking by reference code + phone via a security-definer RPC
  that only reveals that one booking, not the whole table.
- **Decline reasons** — admins can decline with a reason, which gets included
  in the WhatsApp message so the client knows what to do next.
- **Notification audit log** — every WhatsApp send attempt (success or
  failure) is recorded in `notification_log` for troubleshooting.
- **Blackout dates** — block a specific day (servicing, holiday) via
  `vehicle_blackouts` without touching the weekly schedule.

## Ideas for what to add next

- SMS fallback (Twilio) for clients without WhatsApp.
- A driver-facing view (just today's confirmed rides) if a driver isn't the
  same person as the dispatcher.
- Recurring bookings (e.g. a weekly vet visit).
- Payment collection (Stripe) before confirmation.
- Push the `notify` step into a **Database Webhook** (Supabase Dashboard →
  Database → Webhooks) on `bookings` status changes instead of calling it
  from `admin.js` — keeps notification logic server-side even if you later
  add another way to confirm bookings (e.g. an API).
