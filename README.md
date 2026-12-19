# Pëllumbat e Paqes — website

Website for Pëllumbat e Paqes, a wedding, events, bar and restaurant venue in Tirana
(Rruga e Arbërit 1). Albanian by default, with an English switch.

**Visitors** see a photo slideshow and gallery, the bar menu (loaded from the database), and one
booking form for two kinds of request:
- wedding and event enquiries (event type, guest count, phone)
- table bookings, with live seats per time slot

Visitors can also cancel a request with its code. The page also has FAQs, contact details, and a
Google map that loads only if they click.

**Staff** use `/admin` to:
- review requests in a list or calendar
- filter them by status, type and date
- edit a request, change its status (and email the guest), or send a ready-made WhatsApp message
- export requests to CSV
- manage the menu: add, edit, hide, reorder and delete items

**Hosting** is all on Cloudflare's free tier: Pages for the files in `public/`, Pages Functions for
the API in `functions/`, and a D1 database. Bookings are protected by Cloudflare Turnstile, emails
are sent through Resend, and visits are counted with Cloudflare Web Analytics (no cookies).

## Project layout

```text
public/        Everything visitors download: pages, styles.css, script.js, i18n.js (texts), admin.*,
               privacy.html, images, fonts, and _headers (security headers)
functions/     The API (/api/*). One file per route; _shared.js, _auth.js and _email.js are helpers
migrations/    Database changes, applied in order by Wrangler (never edit one that is live: add a new file)
seed.sql       The starting menu
assets-src/    Original photos (not deployed). `npm run images` builds the web versions
scripts/       Helpers: images, translations, custom domain, backups, syntax check
tests/         Automated tests (node --test) that run the real API code and migrations
```

## Run it locally

You need Node.js 22.13 or newer.

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
```

Open `.dev.vars` and set `ADMIN_PASSWORD`. Then create the local database (first time only):

```powershell
npm run db:migrate:local
npm run db:seed:local
```

Start the site:

```powershell
npm run dev
```

- Website: http://localhost:8788
- Admin: http://localhost:8788/admin

On localhost, the Turnstile check is skipped. Without `RESEND_API_KEY`, no emails are sent.

## Everyday tasks

| Task | How |
| --- | --- |
| Change a text | Edit `public/i18n.js` (both languages), then run `npm run i18n` to copy the Albanian text into `index.html` |
| Change the menu | `/admin` → Menu. Items with the same sub-category (Kafeteri, Birrë…) are shown together |
| Add or replace a photo | Put the original in `assets-src/venue/`, run `npm run images`, then use `/assets/venue/<name>.webp` |
| Banner for a drinks sub-category | Name the photo after the sub-category, e.g. "Pije Vendi" → `assets-src/categories/pije-vendi.jpg`, then run `npm run images` |
| Use your own domain | `npm run set-domain -- your-domain.al`, then deploy (details in DEPLOY.md) |
| Check everything | `npm run check` (syntax) and `npm test` (tests) |

`npm run deploy` runs the check and the tests first and stops if either fails. Before deploying,
apply any new database migrations with `npm run db:migrate:remote`. See [DEPLOY.md](DEPLOY.md).

## Still needed from the venue

- **Opening hours** for the bar and restaurant. The site currently says "Kontaktoni për orarin"
  (contact us for hours).
- **The food menu.** Only the event-menu placeholders exist. Add real dishes and prices in the admin.
- **Sharper photos.** The current ones are at most 904 px wide and look soft on large screens.
  Originals of 2000 px or more would be ideal.
- **Reviews.** The site links to Google reviews and Instagram rather than showing quotes. Real
  quotes (with the guests' permission) can be added later.
- **Privacy page** (`/privacy`). Read it once and adjust anything that differs in practice, such as
  how long records are kept.
