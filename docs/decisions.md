# Decisions

Short records of choices that are not obvious from the code, and why they were made. Add new entries at the bottom.

## 1. Visibility is decided in one place, on the server

Every profile read (profile page, search cards, export) goes through `VisibilityService`. Fields a viewer may not see are left out of the response entirely, not masked, so a payload never hints that something is hidden. The owner always sees everything.

## 2. Search only ever uses public information

The search index text (`search_text`) is built from PUBLIC fields only. Search result cards contain PUBLIC fields only, even for a viewer who has been approved; approved-only details need the profile page.

**Filters follow the same rule.** The county and occupation filters only match a profile whose county or occupation is PUBLIC. Without this, filtering by county would reveal the county of someone who hid it. Covered by a regression test in `search-export.spec.ts`.

## 3. No coordinates, no live location

Location is a county (from a lookup table) plus a free-text area. There is no geolocation anywhere, and the `Permissions-Policy` header disables it. "Status" (for example "Open now") is set by the owner and expires automatically after 1 to 24 hours.

## 4. Sessions live in PostgreSQL, not Redis

Session tokens are stored hashed in the database. This keeps sessions durable across a Redis restart and makes "list my sessions" and "sign out everywhere" simple queries. Redis is used for rate-limit counters and the job queue only.

## 5. CSRF: Origin check plus double-submit token

State-changing requests must carry an allowed `Origin` and an `x-csrf-token` header equal to the `csrf` cookie. Cookies are `SameSite=Lax`. The web app and API are on different ports (and in production, different hosts), so CORS allows credentials only for the configured web origins.

## 6. One-time codes are bound to the phone number

The code is stored as an HMAC over the phone number and code with a server secret, expires after 5 minutes (`OTP_TTL_SECONDS`), allows a limited number of attempts, and is single use. A new request invalidates the previous one. The same response is returned whether or not the number has an account.

## 7. Sensitive columns are encrypted in the application

Contact values and business customer details use AES-256-GCM with key identifiers, so keys can be rotated (`rotate-keys`) without downtime. IP addresses are stored only as HMAC hashes.

## 8. The audit log cannot be edited

A database trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` on `audit_logs`, so even an application bug cannot rewrite history. Audit rows have no foreign key to users, so they survive account deletion.

## 9. Account deletion has a grace period

Deleting an account hides it immediately and schedules a delayed background job (BullMQ). Signing in again during the grace period cancels the deletion. The length is `DELETION_GRACE_PERIOD_DAYS`.

## 10. Photos are re-encoded

Uploads are decoded by an image library, resized and re-encoded to WebP, which removes EXIF (including GPS) and other metadata. They are stored under random names in a private bucket and served through short-lived signed URLs.

## 11. Web CSP keeps `style-src 'unsafe-inline'`

Scripts are locked to a per-request nonce with `strict-dynamic` and there is no inline script allowance. Inline styles are still permitted because Next.js and Tailwind emit them; removing that needs nonce support for styles. Accepted for now. Revisit before launch.

## 12. Local object storage uses `pgsty/minio`

MinIO stopped publishing community images, so `docker-compose.yml` uses a community rebuild with the same S3 API. Replace it with your own pinned image or a managed S3 service outside local development.

## 13. End-to-end tests read the sign-in code from the API log

In development the console SMS provider prints the code to the API log. The Playwright setup starts the API through `apps/web/e2e/run-api.mjs`, which copies the log to `apps/web/.e2e/api.log`, and the test reads the newest code from there, just as a person reads a text message. The test never reuses an already running API, because only the one it starts writes that file.

The test changes visibility through the API using the owner's real session instead of driving the 1,500-line editor screen. The rules are enforced on the server, which is what the test proves. Driving the editor itself is a sensible later addition.
