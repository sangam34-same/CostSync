# CostSync + Gulf Volt shop

**CostSync is an AI pricing agent for small retailers.** When a supplier changes a cost, by email,
Telegram (text, photo or PDF) or a pasted message, CostSync reads it, works out a fair new
shelf price, checks competitors, and asks the owner on Telegram. Only after the owner taps a button
does the price change in the shop.

One Next.js app on Cloudflare Workers with a Neon Postgres database: the **Gulf Volt** storefront, customer and
seller accounts, the owner panel, the impact page and the agent all live in this repository and deploy
to one URL. Everything is code: no workflow tool or tunnel.

Live demo: https://costsync.costsync.workers.dev · Impact page for judges: https://costsync.costsync.workers.dev/impact

## The problem we solve

Suppliers change their prices by email, chat, PDF and paper bill. In a small shop, one busy owner has to notice each
change, find the product, work out a new price, check what others charge and edit the shop. When a change is missed, the
shelf price stays the same and every sale earns less, often unnoticed until the end of the month.

| The problem for a small shop | What CostSync does |
|---|---|
| Price changes arrive in many places | Reads email day and night, plus text, photos and PDFs sent on Telegram |
| Repricing by hand is slow | Works out a fair price in seconds, with the profit and the reason |
| A wrong price costs money | Checks each number against the supplier's own line, and never suggests a price below cost |
| Owners fear losing control | Nothing changes until the owner taps a button |
| Busy owners forget | Sends one reminder a day until they decide |
| It is hard to know if a supplier is still a good deal | Searches for other suppliers with contacts and prices, when the owner asks |

**Example.** A supplier raises an SSD from $67.14 to $72.51. If the owner misses it, each sale earns $5.37 less. CostSync
suggests a new price, the owner taps once, and the shop shows it within seconds.

## How it works

```
supplier email / Telegram / pasted text
  → AI gatekeeper: is this a real supplier price update for our products?   (lib/classify.ts)
  → AI reads the prices (text, photo or PDF)                                (lib/extract.ts, lib/ai.ts)
  → trust checks: every number must appear in the quoted line of the message (lib/verify.ts)
  → match products, convert currency, compute prices                        (lib/match.ts, lib/pricing.ts)
  → market price of similar products (Google Shopping via Serper)           (lib/market.ts)
  → price guard: never below the minimum margin, under rivals when possible (lib/decisions.ts)
  → AI picks the best of the safe prices and says why                       (lib/best-price.ts)
  → approval card on Telegram: best price and why, market price, buttons         (lib/telegram.ts)
  → owner taps → shop price changes in one SQL statement                    (lib/pending.ts)
```

## The approval card

A plain Telegram message with only what the owner needs to decide (example):

```
Wireless Headphones · ELX-1005
Supplier cost: $178.56 → $187.49 (▲ 5%)
Shop price now: $249.99 · $62.50 profit each

💰 Best price: $262.99 · $75.50 profit each
🤖 AI: Good profit while staying well below the market price.
📊 Market price: $302.65 · 6 similar, $195.21 to $399.00
At $301.99: $114.50 profit each

[ ✓ Approve $262.99 ]
[ Market $301.99 ] [ Split $256.99 ]
[ Keep $249.99 ]
[ Decline ]
```

Example sellers and the supplier's exact line are in a fold-out section below. After a tap, the card
becomes a short receipt.

**How the market price is found.** The search asks for the product near its current shop price. Used
items, cases, bundles, other sizes and offers outside 60% to 160% of the shop price are dropped. The
market price is the middle (median) price of what is left, and needs at least 3 similar offers;
otherwise the card says that too few or none were found.

After every real price change on the website, from a Telegram tap, the owner panel or a product edit, the bot
sends one short message: `Price changed on the website · Wireless Headphones: $249.99 → $262.99`. Keep and
Decline send nothing when the price stays the same.

## Ask the agent

The owner can write to the bot in plain words: *Which products make the least profit?*, *What is running out?*,
*Which prices changed lately?* The AI only works out what is being asked (`lib/ask.ts`). Code writes the answer from
the shop's own records, so no number is invented.

**Supplier research** (`lib/supplier-search.ts`) runs only when the owner asks, for example *give me a cheap supplier
for earbuds* or *find a wholesaler for graphics cards in Dubai*. It searches the USA, Hong Kong, the UAE, the UK, India
and the wider web, or one named place, then lists up to five suppliers with phone, email, address and the price their
own site shows. Details that are not published say "not listed". Limits: 12 searches a day, and the same question is
answered from memory for 24 hours. The suppliers are not vetted; the owner should check them before paying.

**Reminders and reports.** Unanswered cards bring one reminder a day until the owner decides, plus a daily summary and a
Friday report.

## Paper bills and PDFs

- **Paper bill:** the owner photographs it and sends the photo to the Telegram bot.
- **PDF bill:** send the file to the same bot. PDFs with text and scanned PDFs both work (up to 15 MB).
- **Email:** PDFs and photos attached to a supplier email are read too, up to 5 files per email. Pictures under
  25 KB are treated as signature logos and skipped. A change found in both the body and a file makes one card.

All of them follow the same steps as a typed message. The price of one unit is used, not the line total. A photo
or scan has no text to check the AI against, so its card asks the owner to check the cost on the bill, and points
out an unusually big change (40% or more). File rules are in `lib/bill-file.ts`.

## Rules the code enforces

- **No price changes without the owner.** Each Telegram card (or the owner panel) offers:
  - **Approve**: the best price (see below).
  - **Market**: the market price. When that is too low for the minimum margin, it becomes **Near market**:
    the closest price that still keeps the margin.
  - **Split**: halfway between today's price and the updated one.
  - **Keep**: today's price stays; the stored cost is updated. Split and Keep may go under the minimum margin, and the
    card then says so, but they are never below the supplier's price.
  - **Decline**: nothing changes, not even the stored cost.
- **Best price: AI chooses, code sets the limits** (`lib/best-price.ts`). Code lists the safe prices: each keeps the
  minimum margin, none is above the market price, and none raises the price by more than the supplier did. The AI
  picks the best one for the shop and its customers and gives a short reason. A price outside the list is refused,
  and code picks (today's margin, up to the market price) when the AI is unavailable. When even the lowest
  profitable price is above the market, that price is used and the card says so.
- **Never below the supplier's price.** No button sells at a loss. A market price below the supplier's price is shown
  for information only, and the card says so.
- **Profit first, then competitors.** The recommended price always keeps the product's minimum margin.
- **The AI never makes up a number.** It reads messages and picks from the safe prices. All arithmetic is in `lib/pricing.ts`, `lib/decisions.ts` and `lib/psychology.ts`.
  A price is used only if it appears in the exact line the AI quotes, and that line is in the message
  (photos and scans have no text, so there the owner is asked to check).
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
- **Seller sign-up.** **Seller login → Seller sign up** (or `/?signup=seller`) opens the panel at once with **limited
  access**: the dashboard, price decisions and pasting a supplier message (40 a day for all limited accounts together).
  Names, email addresses, product edits, team and reports stay with the owner, who can give full access or remove a
  seller in **Team**. `OWNER_EMAILS` accounts always have full access.
- **Back button.** Impact, Owner panel and Privacy each have one **Back** button that returns to the previous page.
- **Poster carousel.** Product posters with live photos and prices, led by a sale card while a sale is running,
  sliding right to left every 5 seconds without stopping. Edit `promo`, `posters` and `everyday` in `public/config.js`.
- **One-time codes.** While a sale is running, each visit gets its own code (for example `XMAS-7KQ4P`) from
  `POST /api/store/promo-code`: usable once, expires after `PROMO_CODE_HOURS` or when the sale ends.

## Setup

```powershell
npm install
copy .env.example .env.local    # fill in the values (see comments in the file); the same file as .dev.vars for Cloudflare
npm run db:push                 # create tables in Neon
npm run seed                    # 36 Gulf Volt products (clears demo data)
npm run dev                     # http://localhost:3000
npm test                        # unit tests
npm run gmail:test              # check the Gmail connection (App Password)
npm run gmail:watch             # local stand-in for the scheduler: checks email every 30 s
# see TESTING.md for the test scenarios
```

Accounts: enable Neon Auth on the branch (`neon neon-auth enable`), add the site as a trusted domain
(`neon neon-auth domain add https://YOUR-APP.workers.dev`), require email verification
(`neon neon-auth config email-password update --require-email-verification true`), then set
`NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET` and `OWNER_EMAILS`.

## Deploy on Cloudflare

1. `npx wrangler login`, then put every setting from `.env.example` in `.dev.vars` (never committed) and upload them:
   `npx wrangler secret bulk .dev.vars`.
2. `npm run db:push`, then `npm run seed`.
3. `npm run build:cf`, then `npx wrangler deploy`.
4. Register the Telegram webhook once:
   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$env:TELEGRAM_BOT_TOKEN/setWebhook" -ContentType "application/json" -Body (@{ url = "https://YOUR-APP.workers.dev/api/telegram"; secret_token = $env:TELEGRAM_WEBHOOK_SECRET; allowed_updates = @("message","callback_query") } | ConvertTo-Json)
   ```

The schedules are in `wrangler.jsonc` and run in `cf-worker.mjs` with no page open: supplier email every 10 seconds, the
reminder at 04:00 UTC, the daily summary at 17:55 UTC and the report on Fridays at 06:00 UTC. The quick email check asks
Gmail first and leaves the database asleep when there is no new mail.

## Routes

| Route | Who | Check |
|---|---|---|
| `GET /api/store/products`, `GET /api/store/version`, `GET /api/store/history`, `POST /api/store/order`, `POST /api/store/promo-code` | anyone | rate limit; no cost, margin or supplier |
| `GET/POST /api/auth/*`, `GET /api/me` | anyone | Neon Auth session cookie |
| `POST /api/seller/apply` | signed-in, email-verified user | opens limited seller access; the owner can raise or remove it |
| `GET/POST /api/owner/sellers` | seller | approve, decline or remove seller access |
| `GET/POST /api/owner/pending`, `GET /api/owner/insights`, `POST /api/ingest/email` | seller or judge login | session; judges get no private details |
| `POST /api/store/product-save`, `POST /api/owner/reset` | seller | seller session (or `x-owner-key` for scripts) |
| `POST /api/telegram` | Telegram | `x-telegram-bot-api-secret-token`; only `OWNER_CHAT_ID` and joined demo judges may send files or press buttons |
| `GET/POST /api/whatsapp` | Meta | verify token; `X-Hub-Signature-256`; sender in `WHATSAPP_ALLOWED_NUMBERS` |
| `GET/POST /api/cron/gmail`, `GET /api/cron/remind`, `GET /api/cron/friday-report`, `GET /api/cron/daily-summary` | scheduler or seller | `Authorization: Bearer CRON_SECRET` or seller session |

## Layout

```
public/            shop.html (served at /), config.js (offer + posters), products.js, img/
app/               owner panel, impact page, privacy page, API routes (api/*)
lib/pipeline.ts    processSupplierInput() and decisions
lib/classify.ts    AI gatekeeper for the inbox
lib/gmail.ts       Gmail API reader (OAuth) · lib/imap.ts Gmail IMAP reader (App Password)
lib/promo.ts       one-time offer codes · lib/auth-server.ts accounts (Neon Auth)
lib/               ai, extract, verify, match, pricing, psychology, decisions, market, checkout, telegram, pending, audit, db, schema
scripts/           seed, gmail-connect, gmail-test, gmail-watch
tests/             unit tests (`npm test`)
```

## Notes

- Models are set by `TEXT_MODEL`, `VISION_MODEL` and `BACKUP_MODEL` (Groq first, Gemini as backup and for
  scanned PDFs). If a model is retired, change the setting; no code change is needed.
- Invented product names (for example "Nova X Smartphone") have no similar listings, so their card shows no
  market price. General names ("Soundbar") and real product names match well.
- The products, supplier costs and monthly sales figures are demo data. Demo prices were set in December 2026,
  near the market price where enough similar products were found. Set real costs in Owner view or in `lib/seed-data.ts`.
- Login emails use Neon's shared sender (fine for a demo); production should use your own SMTP.
- The in-memory rate limit is per server instance: it slows abuse but is not a global limit.
- WhatsApp: the code for text messages is ready (`app/api/whatsapp`), but it is not connected in the live demo.

## Judge login on the website

Judges can sign up under **Seller login → Seller sign up** and get the limited panel at once; no approval is needed.
A judge can use the dashboard, decide on
prices, check email and paste a supplier message. The server refuses product edits, the team list, reports
and reset, and hides email addresses, sender names and activity details. The login can be shared: it cannot
change its own password or email.

## Demo judges on Telegram

Set `JUDGE_JOIN_CODE`. A judge opens the bot and sends `/join <code>`; from then on they receive every approval card and can tap its buttons, or send supplier texts, photos and PDFs like the owner (notices with customer details, the daily summary and the owner panel stay owner-only). Their decisions change the demo shop and are logged as `judge @name`. The owner sees the code and the list in Owner panel → Tools and can remove judges (or all of them) there. Leave the code empty to switch it off.
