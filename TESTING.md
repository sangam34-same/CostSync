# Testing checklist

Live site: https://costsync.vercel.app · run `npm test` (unit tests) and `npm run typecheck` first.

## One-time setup (about 10 minutes)
1. **Owner account.** On the shop click **Seller login → Seller sign up**, use an email listed in
   `OWNER_EMAILS`, enter the 6-digit code from the email. You land in the owner panel.
2. **Scheduler (optional but recommended).** cron-job.org → `POST https://costsync.vercel.app/api/cron/gmail`
   every minute, header `Authorization: Bearer <CRON_SECRET>`. Without it, email is still checked every
   10 seconds while any page (shop, Impact, owner panel) is open.
3. **Telegram.** The bot token and chat id are set; message the bot once so it can reach you.

## Scenarios
| # | Do this | Expect |
|---|---|---|
| 1 | Email your Gmail from another address, subject "New price list", lines like `- ELX-1010 Mechanical Keyboard: +4%` | Within ~20 s (a shop page open) a card per product on Telegram; unknown products get a "Not in your catalogue" note |
| 2 | Email something unrelated (newsletter, lunch invite) | Nothing on Telegram (the AI gatekeeper skips it) |
| 3 | Tap **Approve** on a card | Pop-up confirmation, the card turns into a short receipt, the shop price changes |
| 4 | Tap **Market** or **Split** (the card shows at most one of them, only when its price is clearly different), **Keep**, **Decline** on other cards | Market = typical price of similar products, Split = halfway, Keep = price unchanged, Decline = nothing changes |
| 5 | Tap a button on an already-decided card | "Already approved/declined" |
| 6 | Shop: copy the offer code, add a product, check out | Code pre-filled, 10% off, order saved, stock drops, Telegram order notice |
| 7 | Use the same code again | "That code has already been used" |
| 8 | Customer **Sign up**, wrong code, right code, log out, log in | Clear error messages, then logged in |
| 9 | Seller sign up with a new email | "Request received"; you get a Telegram note; approve it in the owner panel → that seller can log in |
| 10 | Open Impact, Owner panel, Privacy | One **Back** button each; it returns to the previous page |
| 11 | Open `/owner` logged out | Seller login prompt, no data |
| 13 | Second Telegram account sends `/join CODE` to the bot (code is in Owner panel → Tools) | "You are in"; owner gets a "joined as demo judge" note. Send a supplier text from either account: both get the card, either can tap Approve; both cards turn into the receipt |
| 12 | Owner panel → Overview after an order | Today / 7-day / overall profit, chart bar for today, insights; Products tab → click a row for its history; History tab lists each decision |
| 14 | Send the bot a photo of a paper bill (product code or name, quantity, unit price) | "Reading the bill photo…", then a card per product that says "Read from a picture" |
| 15 | Send the bot a PDF bill | "Reading the PDF bill…", then a card per product with the unit price, not the line total |
| 16 | Email a bill as a PDF or photo with only "see attached" in the text | Cards from the file, and no extra "no price changes" note |

## Reset between rounds
`npm run seed` (or `POST /api/owner/reset` with the owner key; the owner-panel button was removed). It clears proposals, orders, history, the activity
log and offer codes, reloads the 36 products, and keeps Gmail "already handled" markers, accounts and
seller approvals.
