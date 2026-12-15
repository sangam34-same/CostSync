# CostSync + Gulf Volt shop

One Next.js app for Vercel with a Neon Postgres database: the Gulf Volt storefront, the owner
panel and the CostSync agent live in this one project and deploy to one URL. Everything is code in
this repository: no workflow tool or tunnel is needed. Supplier price changes come in by Gmail, Telegram (text, photo, PDF), WhatsApp (text) or a
pasted email; AI reads them; code calculates prices; the owner approves on Telegram or in the
owner panel; only then the shop price changes.

Rules the code enforces:

- No real price changes without the owner's decision. On each card the owner picks:
  - **Pass on**: charge the full new price.
  - **Split**: meet halfway between the old and the new price.
  - **Absorb**: keep the old price and take the cost change in the margin.
  - **Reject**: nothing changes, not even the stored cost.

  The card shows the margin each choice leaves and warns below the product's minimum. The decision is applied in one SQL statement, so a double tap cannot apply it twice.
- Pending proposals expire after `PENDING_EXPIRY_HOURS` (48 by default). A newer cost for the same SKU replaces the older proposal.
- Public routes never return cost or margin.
- The AI only reads. All arithmetic is in `lib/pricing.ts` and `lib/psychology.ts`.
- The agent sends no negotiation emails, and Gmail access is read-only.
- Every price the AI reads must appear in the line it quotes, and that line must be in the supplier's message; otherwise the line is dropped and the owner is told.
- Supplier prices in another currency are converted with `FX_RATES` (for example `AED:0.25`). With no rate the line is skipped, never guessed.
- Orders are priced from the database, never from the browser, and stock is taken in the same statement that saves the order.

## The shop

The storefront is the original Gulf Volt site, kept as plain HTML in `public/`:

| File | What it is |
|---|---|
| `public/shop.html` | the shop and its Owner view, served at `/` |
| `public/config.js` | points the shop at this app's API (`/api/store/...`) and sets the currency symbol |
| `public/products.js` | product names, photos and specs; prices there are only the offline fallback |
| `public/img/` | product photos (public web sources; check each licence before commercial use) |

`/impact` is the page for mentors and judges: the problem, how the agent works, and live numbers
from the database (margin protected, cost changes caught, owner decision time, trust checks, latest
decisions). It refreshes every 20 seconds and explains how each number is worked out.

`/owner` is the CostSync owner panel: pending proposals with Pass on, Split, Absorb and Reject, Check email now,
the sample supplier email, add a product, reset demo data and the audit log.
In the shop's Owner view, a product's **Supplier email domain** makes emails from that domain count as supplier emails.

## Pricing rule

`lib/pricing.ts` → `priceFromCost()`: net price = cost ÷ (1 − minimum margin), shelf price = net price × (1 + VAT),
then `lib/psychology.ts` rounds up to the price ending (`PRICE_ENDING`, default `.99`).
To change the rule, edit `priceFromCost()` and the expected numbers in `tests/pricing.test.ts`, then run `npm test`.

## Local setup

```powershell
npm install
copy .env.example .env.local    # then fill in DATABASE_URL and the keys you have
npm run db:push                 # create tables in Neon
npm run seed                    # the 36 Gulf Volt products (clears demo data)
npm run dev                     # shop at http://localhost:3000, owner panel at /owner
npm test
```

## Deploy on Vercel (Hobby)

1. Push this folder to a private GitHub repository.
2. Vercel → Add New Project → import it (Next.js defaults).
3. Vercel Storage → connect a Neon Postgres database (sets `DATABASE_URL`).
4. Add every variable from `.env.example`, then deploy.
5. From your computer, with `DATABASE_URL` in `.env.local`: `npm run db:push`, then `npm run seed`.
6. Register the Telegram webhook once (PowerShell):
   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$env:TELEGRAM_BOT_TOKEN/setWebhook" -ContentType "application/json" -Body (@{ url = "https://YOUR-APP.vercel.app/api/telegram"; secret_token = $env:TELEGRAM_WEBHOOK_SECRET; allowed_updates = @("message","callback_query") } | ConvertTo-Json)
   ```
7. Google Cloud: create an OAuth client, set the consent screen to **In production** (in Testing,
   refresh tokens expire after about 7 days), sign in once with the owner Gmail using the
   `https://www.googleapis.com/auth/gmail.readonly` scope, and save the refresh token as `GOOGLE_REFRESH_TOKEN`.
8. Hobby cron runs at most once a day, so use an external scheduler (for example cron-job.org) to call
   `GET https://YOUR-APP.vercel.app/api/cron/gmail` every minute with header
   `Authorization: Bearer <CRON_SECRET>`. The **Check email now** button in `/owner` is the manual backup.
9. `vercel.json` schedules only the Friday report (Fridays 06:00 UTC).

## Routes

| Route | Who | Check |
|---|---|---|
| `GET /api/store/products`, `GET /api/store/history`, `POST /api/store/order` | anyone | rate limit; no cost, margin or supplier |
| `POST /api/store/product-save` | owner | owner key in `x-owner-key` or in the form body (`ownerKey`) |
| `POST /api/owner/reset`, `GET/POST /api/owner/pending`, `POST /api/ingest/email` | owner | `x-owner-key` = `OWNER_KEY` |
| `POST /api/telegram` | Telegram | `x-telegram-bot-api-secret-token`; only `OWNER_CHAT_ID` may send files or press buttons |
| `GET/POST /api/whatsapp` | Meta | verify token; `X-Hub-Signature-256`; sender in `WHATSAPP_ALLOWED_NUMBERS` |
| `GET /api/cron/gmail`, `GET /api/cron/friday-report` | scheduler or owner | `Authorization: Bearer CRON_SECRET` or owner key |

## Layout

```
public/         Gulf Volt storefront (shop.html served at /), photos, config
app/            owner panel (owner/page.tsx), API routes (api/*)
lib/pipeline.ts processSupplierInput(): extract → match → price → market → psychology → pending → Telegram card
lib/            ai, extract, verify, match, pricing, psychology, market, checkout, gmail, telegram, pending, audit, db, schema
scripts/seed.ts sample catalogue
tests/          unit tests for the pure functions
```

## Notes

- Model names live in `TEXT_MODEL`, `VISION_MODEL`, `BACKUP_MODEL`. Check Groq's model list before the demo.
- The shop's product names are generic (for example "Nova X Smartphone"), so live Google Shopping search
  will rarely match them. Enter competitor prices in the product form; they are used when live search finds nothing.
- Seed costs are demo values (75% of the net price). Set real costs in the shop's product form or in `lib/seed-data.ts`.
- The currency symbol in `public/config.js` and `CURRENCY` in the settings must match (default: € and EUR).
- The rate limit is in memory per server instance, so it slows abuse but is not a global limit.
- A Gmail message is marked handled before it is processed, so a crash mid-way skips it rather than
  risking a double proposal. Paste it in `/owner` to re-run it.
- WhatsApp handles text only. Use Telegram for photos and PDFs.
