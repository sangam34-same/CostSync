# CostSync + Gulf Volt shop

**CostSync is an AI pricing agent for small retailers.** When a supplier changes a cost, by email,
Telegram (text, photo or PDF), WhatsApp or a pasted message, CostSync reads it, works out a fair new
shelf price, checks competitors, and asks the owner on Telegram. Only after the owner taps a button
does the price change in the shop.

One Next.js app on Vercel with a Neon Postgres database: the **Gulf Volt** storefront, customer and
seller accounts, the owner panel, the impact page and the agent all live in this repository and deploy
to one URL. Everything is code: no workflow tool or tunnel.

Live demo: https://costsync.vercel.app · Impact page for judges: https://costsync.vercel.app/impact

## How it works

```
supplier email / Telegram / WhatsApp / pasted text
  → AI gatekeeper: is this a real supplier price update for our products?   (lib/classify.ts)
  → AI reads the prices (text, photo or PDF)                                (lib/extract.ts, lib/ai.ts)
  → trust checks: every number must appear in the quoted line of the message (lib/verify.ts)
  → match products, convert currency, compute prices                        (lib/match.ts, lib/pricing.ts)
  → competitor prices (Google Shopping via Serper)                          (lib/market.ts)
  → price guard: never below the minimum margin, under rivals when possible (lib/decisions.ts)
  → image approval card on Telegram with Approve / Split / Keep / Decline   (lib/card-image.tsx, lib/telegram.ts)
  → owner taps → shop price changes in one SQL statement                    (lib/pending.ts)
```

## Rules the code enforces

- **No price changes without the owner.** Each Telegram card (or the owner panel) offers:
  - **Approve**: the recommended price. Cost up: the price moves in proportion, keeping today's margin.
    Cost down: the price drops by exactly the saving, keeping today's profit per unit.
  - **Split**: halfway between today's price and the recommended one.
  - **Keep**: today's price stays; only the stored cost is updated.
  - **Decline**: nothing changes, not even the stored cost.
- **Profit first, then competitors.** No option is ever below the product's minimum margin; when the
  margin allows, the price is set just under the cheapest competitor. The card shows margin, the change
  in monthly profit, and where the price sits against rivals.
- **The AI only reads.** All arithmetic is in `lib/pricing.ts`, `lib/decisions.ts` and `lib/psychology.ts`.
  A price is used only if it appears in the exact line the AI quotes, and that line is in the message.
- **One decision per card.** The decision, product update, price history and audit row are one SQL
  statement, so a double tap cannot apply twice. Cards expire after `PENDING_EXPIRY_HOURS` (48).
- **Currency is converted, never guessed** (`FX_RATES`). Competitor prices in other currencies are converted too.
- **Public routes never return cost or margin.** Orders are priced from the database; stock and the
  one-time offer code are taken in the same statement that saves the order.
- **Gmail access is read-only**, and the agent sends no emails to suppliers.

## The website

| Path | What it is |
|---|---|
| `/` | Gulf Volt shop (`public/shop.html`): offer carousel, live prices, cart and checkout |
| `/?login=seller` | Seller login (opens straight into the owner panel) |
| `/owner` | Seller dashboard with tabs: **Overview** (profit today / 7 days / overall, 14-day chart, insights, agent stats), **Approvals**, **Products** (margin, stock, sales and a price/cost history per product), **History** (every decision with before/after and monthly profit effect, plus the audit log), **Team** (seller requests), **Tools** (paste a supplier email) |
| `/impact` | For mentors and judges: the problem, how the agent works, live impact numbers. Not linked from the customer shop; the seller menu links to it, and the direct address works for anyone |
| `/privacy` | Privacy policy (Gmail read-only, which services see data) |

- **Accounts (Neon Auth).** Customers sign up and log in from the shop header; every new account
  confirms its email with a 6-digit code. The **seller** is any verified account whose email is in
  `OWNER_EMAILS`; only the seller sees Owner view and the owner panel, and owner APIs check the session.
- **Seller sign-up.** **Seller login → Seller sign up** (or `/?signup=seller`) creates a seller account and a
  request. Nobody gets the seller portal by signing up: the owner approves or declines each request in the
  owner panel (**Seller requests**) and is told on Telegram. `OWNER_EMAILS` accounts are always approved.
- **Back button.** Impact, Owner panel and Privacy each have one **Back** button that returns to the previous page.
- **Offer carousel.** A Christmas sale card plus three product posters (live photos and prices),
  sliding right to left every 5 seconds without stopping. Edit `promo` and `posters` in `public/config.js`.
- **One-time codes.** Each visit gets its own code (for example `XMAS-7KQ4P`) from
  `POST /api/store/promo-code`: usable once, expires after `PROMO_CODE_HOURS` or when the sale ends.

## Setup

```powershell
npm install
copy .env.example .env.local    # fill in the values (see comments in the file)
npm run db:push                 # create tables in Neon
npm run seed                    # 36 Gulf Volt products (clears demo data)
npm run dev                     # http://localhost:3000
npm test                        # unit tests
npm run gmail:test              # check the Gmail connection (App Password)
npm run gmail:watch             # local stand-in for the scheduler: checks email every 30 s
# see TESTING.md for the test scenarios
```

Accounts: enable Neon Auth on the branch (`neon neon-auth enable`), add the site as a trusted domain
(`neon neon-auth domain add https://YOUR-APP.vercel.app`), require email verification
(`neon neon-auth config email-password update --require-email-verification true`), then set
`NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET` and `OWNER_EMAILS`.

## Deploy on Vercel

1. Import the repository in Vercel (Next.js defaults), or run `vercel deploy --prod` from this folder.
2. Add every variable from `.env.example` under Project → Settings → Environment Variables.
3. With `DATABASE_URL` in `.env.local`: `npm run db:push`, then `npm run seed`.
4. Register the Telegram webhook once:
   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$env:TELEGRAM_BOT_TOKEN/setWebhook" -ContentType "application/json" -Body (@{ url = "https://YOUR-APP.vercel.app/api/telegram"; secret_token = $env:TELEGRAM_WEBHOOK_SECRET; allowed_updates = @("message","callback_query") } | ConvertTo-Json)
   ```
5. Email checking: Vercel Hobby cron runs once a day (a per-minute schedule is rejected at deploy), so email is
   checked three ways: (a) **self-driving**: the shop, Impact and owner panel call `POST /api/store/tick` every
   30 seconds while open, a database claim lets at most one check run per 30-second window; (b) a daily
   Vercel cron as a safety net; (c) an external scheduler (cron-job.org), recommended, to
   `POST https://YOUR-APP.vercel.app/api/cron/gmail` every minute with header
   `Authorization: Bearer <CRON_SECRET>`. This check asks Gmail first and opens the database only when recent
   mail matches (plus one full check each hour), so the free Neon and Vercel limits last all month. **Check email now** in `/owner` is the manual backup.
6. `vercel.json` schedules the Friday report (Fridays 06:00 UTC).

## Routes

| Route | Who | Check |
|---|---|---|
| `GET /api/store/products`, `GET /api/store/history`, `POST /api/store/order`, `POST /api/store/promo-code` | anyone | rate limit; no cost, margin or supplier |
| `GET/POST /api/auth/*`, `GET /api/me` | anyone | Neon Auth session cookie |
| `POST /api/store/tick` | anyone | self-driving email check; one per 30 s window, returns nothing about the mailbox |
| `POST /api/seller/apply` | signed-in, email-verified user | files a seller request; the owner decides |
| `GET/POST /api/owner/sellers` | seller | approve, decline or remove seller access |
| `POST /api/store/product-save`, `GET/POST /api/owner/pending`, `POST /api/owner/reset`, `POST /api/ingest/email` | seller | seller session (or `x-owner-key` for scripts) |
| `POST /api/telegram` | Telegram | `x-telegram-bot-api-secret-token`; only `OWNER_CHAT_ID` may send files or press buttons |
| `GET/POST /api/whatsapp` | Meta | verify token; `X-Hub-Signature-256`; sender in `WHATSAPP_ALLOWED_NUMBERS` |
| `GET/POST /api/cron/gmail`, `GET /api/cron/friday-report` | scheduler or seller | `Authorization: Bearer CRON_SECRET` or seller session |

## Layout

```
public/            shop.html (served at /), config.js (offer + posters), products.js, img/
app/               owner panel, impact page, privacy page, API routes (api/*)
lib/pipeline.ts    processSupplierInput() and decisions
lib/classify.ts    AI gatekeeper for the inbox
lib/card-image.tsx Telegram approval card drawn as an image (next/og), fonts in lib/fonts (OFL)
lib/gmail.ts       Gmail API reader (OAuth) · lib/imap.ts Gmail IMAP reader (App Password)
lib/promo.ts       one-time offer codes · lib/auth-server.ts accounts (Neon Auth)
lib/               ai, extract, verify, match, pricing, psychology, decisions, market, checkout, telegram, pending, audit, db, schema
scripts/           seed, gmail-connect, gmail-test, gmail-watch
tests/             unit tests for the pure functions
```

## Notes

- Models are set by `TEXT_MODEL`, `VISION_MODEL` and `BACKUP_MODEL` (Groq first, Gemini as backup and for
  scanned PDFs). If a model is retired, change the setting; no code change is needed.
- Demo product names are generic (for example "Nova X Smartphone"), so live competitor search matches
  few listings. Real product names match well; stored competitor prices can be entered in the product form.
- Seed costs are demo values. Set real costs in Owner view or in `lib/seed-data.ts`.
- Login emails use Neon's shared sender (fine for a demo); production should use your own SMTP.
- The in-memory rate limit is per server instance: it slows abuse but is not a global limit.
- WhatsApp handles text only. Use Telegram or email for photos and PDFs.

## Demo judges on Telegram

Set `JUDGE_JOIN_CODE`. A judge opens the bot and sends `/join <code>`; from then on they receive every approval card and can tap Approve / Split / Keep / Decline, or send supplier texts, photos and PDFs like the owner (notices with customer details, the daily summary and the owner panel stay owner-only). Their decisions change the demo shop and are logged as `judge @name`. The owner sees the code and the list in Owner panel → Tools and can remove judges (or all of them) there. Leave the code empty to switch it off.
