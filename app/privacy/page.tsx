import type { Metadata } from "next";
import BackButton from "../components/BackButton";

export const metadata: Metadata = {
  title: "CostSync · Privacy policy",
  description: "How CostSync handles email, supplier documents and shop data.",
};

const updated = "30 December 2026";

export default function PrivacyPage() {
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "48px 20px 80px", lineHeight: 1.6, fontFamily: "system-ui, sans-serif", color: "#1d2433" }}>
      <BackButton />
      <p style={{ margin: "14px 0 0", fontSize: 14 }}>
        <a href="/">Gulf Volt shop</a> · <a href="/impact">About CostSync</a>
      </p>
      <h1 style={{ marginBottom: 4 }}>Privacy policy</h1>
      <p style={{ marginTop: 0, color: "#5b6475" }}>CostSync pricing agent for the Gulf Volt shop. Last updated {updated}.</p>

      <h2>What CostSync does</h2>
      <p>
        CostSync reads price updates from suppliers, works out a fair new shop price, and asks the shop owner to approve it.
        No price changes without the owner&apos;s approval.
      </p>

      <h2>Gmail access</h2>
      <ul>
        <li>CostSync connects only to the shop owner&apos;s own Gmail account, with <b>read-only</b> access (<code>gmail.readonly</code>).</li>
        <li>It looks only at emails from the last 2 days that mention prices (for example “price”, “quote” or “invoice”) or carry an attachment. An AI check then decides which are real supplier price updates; the others are ignored.</li>
        <li>It never sends, deletes, labels or marks emails as read, and never opens emails outside that search.</li>
        <li>Email content is used only to extract product prices. It is not sold, shared for advertising, or used to train AI models by CostSync.</li>
        <li>
          CostSync&apos;s use of information received from Google APIs adheres to the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.
        </li>
      </ul>

      <h2>Where data goes</h2>
      <ul>
        <li><b>AI reading:</b> the sender, subject and first part of each email found by that search are sent to Groq (Google Gemini as a backup) to decide whether it is a price update. For real price updates, the text, photo or PDF is sent too, only to read the prices.</li>
        <li><b>Market prices:</b> product names are searched on Serper (Google Shopping results) to compare competitor prices. When the owner asks for suppliers, the product and place are searched too, and public contact pages of the wholesalers found are read. No customer or shop owner details are sent.</li>
        <li><b>Approvals:</b> price proposals are sent to the owner on Telegram.</li>
        <li><b>Hosting and login:</b> the site runs on Cloudflare Workers; accounts are handled by Neon Auth.</li>
        <li><b>Storage:</b> products, prices, proposals, orders and an audit log are stored in a Neon Postgres database. Full emails are not stored; only the sender address, the subject and the quoted price line are kept.</li>
      </ul>

      <h2>Shop customers</h2>
      <p>
        When you order, your name, email, phone, address and order are stored so the shop can deliver it. They are not used for
        anything else and are not shared except to deliver your order.
      </p>

      <h2>Removing access and data</h2>
      <p>
        The owner can remove CostSync&apos;s Gmail access at any time at{" "}
        <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>. To ask for your data to be deleted,
        contact {contact ? <a href={`mailto:${contact}`}>{contact}</a> : "the shop owner"}.
      </p>
    </main>
  );
}
