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

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  sku: text("sku").notNull(),
  qty: integer("qty").notNull(),
  customerName: text("customer_name").notNull(),
  contact: text("contact").notNull(),
  unitPrice: doublePrecision("unit_price").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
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
