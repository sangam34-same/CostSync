# Testing checklist

Live site: https://costsync.costsync.workers.dev · run `npm test` (unit tests) and `npm run typecheck` first.

## One-time setup (about 10 minutes)
1. **Owner account.** On the shop click **Seller login → Seller sign up**, use an email listed in
   `OWNER_EMAILS`, enter the 6-digit code from the email. You land in the owner panel.
2. **Scheduler.** Nothing to do: Cloudflare checks email every 10 seconds, also with no page open.
3. **Telegram.** The bot token and chat id are set; message the bot once so it can reach you.

## Scenarios
| # | Do this | Expect |
|---|---|---|
| 1 | Email your Gmail from another address, subject "New price list", lines like `- ELX-1010 Mechanical Keyboard: +4%` | Within ~20 s (a shop page open) a card per product on Telegram; unknown products get a "Not in your catalogue" note |
| 2 | Email something unrelated (newsletter, lunch invite) | Nothing on Telegram (the AI gatekeeper skips it) |
| 3 | Tap **Approve** on a card | Pop-up confirmation, the card turns into a short receipt, the shop price changes |
| 4 | Tap **Market**, **Split**, **Keep**, **Decline** on other cards | Market = typical price of similar products, Split = halfway, Keep = price unchanged, Decline = nothing changes. The shop changes first, then the Telegram receipt |
| 5 | Tap a button on an already-decided card | "Already approved/declined" |
| 6 | Shop: add a product, log in, check out | Order saved, stock drops, Telegram order notice |
| 7 | Only while a sale runs (`promo.ends` and `PROMO_ENDS`): use an offer code twice | 10% off the first time, then "That code has already been used" |
| 8 | Customer **Sign up**, wrong code, right code, log out, log in | Clear error messages, then logged in |
| 9 | Seller sign up with a new email | The panel opens with limited access; you get a Telegram note and can change or remove it under Team |
| 10 | Open Impact, Owner panel, Privacy | One **Back** button each; it returns to the previous page |
| 11 | Open `/owner` logged out | Seller login prompt, no data |
| 13 | Second Telegram account sends `/join CODE` to the bot (code is in Owner panel → Tools) | "You are in"; owner gets a "joined as demo judge" note. Send a supplier text from either account: both get the card, either can tap Approve; both cards turn into the receipt |
| 12 | Owner panel → Overview after an order | Today / 7-day / overall profit, chart bar for today, insights; Products tab → click a row for its history; History tab lists each decision |
| 14 | Send the bot a photo of a paper bill (product code or name, quantity, unit price) | "Reading the bill photo…", then a card per product that says "Read from a picture" |
| 15 | Send the bot a PDF bill | "Reading the PDF bill…", then a card per product with the unit price, not the line total |
| 16 | Email a bill as a PDF or photo with only "see attached" in the text | Cards from the file, and no extra "no price changes" note |
| 17 | Send the bot "give me the cheap supplier for earbuds" | "Searching the market…", then up to 5 suppliers with contacts in about 20 seconds |
| 18 | Send the bot "which products make the least profit?" | A list with profit per item and per month |

## Reset between rounds
`npm run seed` (or `POST /api/owner/reset` with the owner key; the owner-panel button was removed). It clears proposals, orders, history, the activity
log and offer codes, reloads the 36 products, and keeps Gmail "already handled" markers, accounts and
seller approvals.
