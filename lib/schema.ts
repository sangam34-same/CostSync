import {
  pgTable,
  text,
  doublePrecision,
  integer,
  bigint,
  timestamp,
  jsonb,
  serial,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";
import type { Decision, PriceOptions } from "./decisions";

export const products = pgTable("products", {
  sku: text("sku").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull().default("General"),
  cost: doublePrecision("cost").notNull(),
  price: doublePrecision("price").notNull(),
  stock: integer("stock").notNull().default(0),
  minMarginPct: doublePrecision("min_margin_pct").notNull().default(20),
  imageUrl: text("image_url"),
  description: text("description"),
  offerLabel: text("offer_label"),
  /** Supplier email domain, e.g. alnoortrading.ae. Emails from it are read and matched. */
  supplierDomain: text("supplier_domain"),
  unitsPerMonth: integer("units_per_month"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PendingStatus = "pending" | "approved" | "rejected" | "expired";

export const pendingChanges = pgTable(
  "pending_changes",
  {
    id: text("id").primaryKey(),
    sku: text("sku").notNull(),
    oldCost: doublePrecision("old_cost").notNull(),
    newCost: doublePrecision("new_cost").notNull(),
    oldPrice: doublePrecision("old_price").notNull(),
    proposedPrice: doublePrecision("proposed_price").notNull(),
    offerLabel: text("offer_label"),
    market: jsonb("market"),
    source: text("source").notNull(),
    supplier: text("supplier"),
    /** The exact line from the supplier message the new cost was read from. */
    quote: text("quote"),
    /** Prices for pass / split / absorb, worked out when the proposal is made (lib/decisions.ts). */
    options: jsonb("options").$type<PriceOptions>(),
    /** What the owner chose: pass, split or absorb (null while pending or when rejected). */
    decision: text("decision").$type<Decision>(),
    finalPrice: doublePrecision("final_price"),
    status: text("status").$type<PendingStatus>().notNull().default("pending"),
    telegramMessageId: bigint("telegram_message_id", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("pending_sku_status_idx").on(t.sku, t.status)],
);

export const priceHistory = pgTable("price_history", {
  id: serial("id").primaryKey(),
  sku: text("sku").notNull(),
  oldPrice: doublePrecision("old_price").notNull(),
  newPrice: doublePrecision("new_price").notNull(),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  approvedBy: text("approved_by"),
});

export const competitorPrices = pgTable("competitor_prices", {
  id: serial("id").primaryKey(),
  sku: text("sku").notNull(),
  seller: text("seller").notNull(),
  price: doublePrecision("price").notNull(),
  currency: text("currency").notNull(),
  url: text("url"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row per order. Lines are in order_lines. */
export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  customerName: text("customer_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  address: text("address").notNull(),
  payment: text("payment").notNull(),
  coupon: text("coupon"),
  subtotal: doublePrecision("subtotal").notNull(),
  discount: doublePrecision("discount").notNull().default(0),
  couponDiscount: doublePrecision("coupon_discount").notNull().default(0),
  shipping: doublePrecision("shipping").notNull().default(0),
  total: doublePrecision("total").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orderLines = pgTable("order_lines", {
  id: serial("id").primaryKey(),
  orderId: text("order_id").notNull(),
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  qty: integer("qty").notNull(),
  unitPrice: doublePrecision("unit_price").notNull(),
  discountPct: doublePrecision("discount_pct").notNull().default(0),
  /** What the item cost the shop when it was sold (excl. VAT). Null on orders placed before this was recorded. */
  unitCost: doublePrecision("unit_cost"),
});

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
  event: text("event").notNull(),
  sku: text("sku"),
  details: jsonb("details"),
  actor: text("actor").notNull(),
});

export const processedMessages = pgTable(
  "processed_messages",
  {
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.source, t.externalId] })],
);

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type PendingChange = typeof pendingChanges.$inferSelect;

/** One-time promo codes handed out by the offer banner: each visit gets its own, usable once. */
export const promoCodes = pgTable(
  "promo_codes",
  {
    code: text("code").primaryKey(),
    pct: doublePrecision("pct").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    orderId: text("order_id"),
  },
  (t) => [index("promo_codes_expires_idx").on(t.expiresAt)],
);

/** Seller (staff) access requests. The owner emails in OWNER_EMAILS are always allowed; anyone else is approved here. */
export const sellerAccess = pgTable("seller_access", {
  email: text("email").primaryKey(),
  name: text("name").notNull().default(""),
  business: text("business").notNull().default(""),
  status: text("status").notNull().default("pending"), // pending | approved | judge | declined
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decidedBy: text("decided_by"),
});

/** Demo judges who joined the Telegram bot with the join code. They get the approval cards and may decide. */
export const demoJudges = pgTable("demo_judges", {
  chatId: bigint("chat_id", { mode: "number" }).primaryKey(),
  name: text("name").notNull().default(""),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The copy of an approval card sent to one judge chat, so it can be redrawn when someone decides. */
export const cardCopies = pgTable(
  "card_copies",
  {
    pendingId: text("pending_id").notNull(),
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    messageId: bigint("message_id", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.pendingId, t.chatId] })],
);
