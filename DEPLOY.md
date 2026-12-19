# Deploying to Cloudflare

The site runs on Cloudflare's free tier:

- **Pages** serves the files in `public/`.
- **Pages Functions** run the `/api/*` routes in `functions/`.
- **D1** is the SQLite database for the menu, reservations, admin sessions and rate limits.
- **Turnstile** protects the booking form from bots.
- **Web Analytics** counts visits.

Emails go through **Resend**.

The live project is `pellumbat-e-paqes` at https://pellumbat-e-paqes.pages.dev.

---

## Updating the live site (the usual routine)

```powershell
npm run backup              # optional: a snapshot of the live database in backups/
npm run db:migrate:remote   # applies only the migrations the live database doesn't have yet
npm run deploy              # runs the syntax check and tests, then uploads the site
```

Always run the migrations **before** deploying code that needs them. Wrangler records applied
migrations in the `d1_migrations` table, so running the command again does nothing.

### First deploy of version 2 (this upgrade)

The live database was created from the old `schema.sql`, so it has no migration history yet.
`npm run db:migrate:remote` will:

1. **Apply `0001_initial.sql`.** On the existing database this does nothing: every statement uses
   `IF NOT EXISTS`.
2. **Apply `0002_events_and_hardening.sql`.** This:
   - adds the event columns (type of request, event type, guest count, language)
   - moves drink sub-categories into their own column
   - adds the `rate_limits` table and value checks
   - **logs everyone out of the admin**, because sessions are now stored hashed
3. **Apply `0003_albanian_spelling.sql`.** This adds ë and ç to the three event-menu rows. Text
   already edited in the admin is left as it is.

Before running it:

- Take a backup with `npm run backup`.
- Set the secrets listed below. Without `TURNSTILE_SECRET_KEY`, the new code turns online bookings
  off rather than accept unprotected ones. The live site has this key already. Check with:
  ```powershell
  npx wrangler pages secret list --project-name=pellumbat-e-paqes
  ```

---

## Secrets

Set each secret once with:

```powershell
npx wrangler pages secret put NAME --project-name=pellumbat-e-paqes
```

| Name | Needed for |
| --- | --- |
| `ADMIN_PASSWORD` | Admin login. Use a long passphrase. |
| `TURNSTILE_SECRET_KEY` | The bot check on bookings. From the Cloudflare dashboard → Turnstile → the site's widget. Its public site key is in `public/index.html`. |
| `RESEND_API_KEY` | Sending emails. Without it, everything works but no emails go out. |
| `OWNER_EMAIL` | Where new-request and cancellation notices are sent. |
| `EMAIL_FROM` | The sender, for example `Pellumbat e Paqes <rezervime@your-domain.al>`. The domain must be verified in Resend (Domains → Add domain, then add the DNS records it shows). Until then, Resend's test sender only delivers to the Resend account's own address, so **guests receive nothing**. |

After changing a secret, deploy again (`npm run deploy`) so the site picks it up.

---

## Your own domain

1. In the Cloudflare dashboard, go to Pages → `pellumbat-e-paqes` → Custom domains → Set up a
   custom domain. Enter the domain. If it is registered with Cloudflare, DNS is set up
   automatically. Otherwise, add the CNAME record it shows. HTTPS follows within minutes.
2. Point the site's links, social previews, sitemap and robots.txt at the new domain:
   ```powershell
   npm run set-domain -- your-domain.al
   ```
3. Add the domain to the Turnstile widget's allowed hostnames (Cloudflare dashboard → Turnstile).
4. Verify the domain in Resend and set `EMAIL_FROM` to an address on it.
5. Deploy: `npm run deploy`.

---

## Backups

The **D1 backup** workflow (`.github/workflows/backup.yml`) runs every night:

1. It exports the live database.
2. It encrypts the export with GPG.
3. It keeps the result for 90 days as a GitHub Actions artifact.

It needs two repository secrets (GitHub → Settings → Secrets and variables → Actions):

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with **D1: Edit** permission.
- `BACKUP_PASSPHRASE`: a long passphrase. Keep a copy in a password manager: without it the
  backups cannot be opened.

The workflow refuses to run without the passphrase, because the exports contain guests' names,
emails and phone numbers.

**Delete backups made before this change.** They were uploaded unencrypted. In GitHub, go to
Actions → D1 backup, open each older run, and delete its artifact.

**Keep the repository private** (GitHub → Settings → General → Danger Zone → Change visibility).
In a public repository anyone signed in to GitHub can download the Actions artifacts, and anyone at
all can read the workflow logs.

**To restore:**

1. Download and unzip the artifact.
2. Decrypt it:
   ```powershell
   gpg --decrypt pellumbat-e-paqes-<date>.sql.gpg > restore.sql
   ```
   On Windows, install Gpg4win first; Git Bash also includes `gpg`.
3. Load it into a **new, empty** D1 database:
   ```powershell
   npx wrangler d1 create pellumbat-e-paqes-restore
   npx wrangler d1 execute pellumbat-e-paqes-restore --remote --file=restore.sql
   ```
4. Check the data, then point `database_id` in `wrangler.toml` at the new database and deploy.

`npm run backup` makes the same export on your own computer, unencrypted, in the gitignored
`backups/` folder.

---

## First-time setup (only for a brand-new Cloudflare account)

1. Install and log in:
   ```powershell
   npm install
   npx wrangler login
   ```
2. Create the database, then copy the `database_id` from the output into `wrangler.toml`:
   ```powershell
   npm run db:create
   ```
3. Create the tables and load the starting menu:
   ```powershell
   npm run db:migrate:remote
   npm run db:seed:remote
   ```
4. Deploy once with `npm run deploy`. The first deploy creates the Pages project.
5. Set the secrets above, then deploy again.

---

## Free tier limits (plenty for a venue)

| Service | Free allowance |
| --- | --- |
| Pages | Unlimited bandwidth, 500 builds a month |
| Functions | 100,000 requests a day |
| D1 | 5 GB storage, 5 million reads and 100,000 writes a day |
| Resend | 3,000 emails a month, 100 a day |
