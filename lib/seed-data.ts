import type { NewProduct } from "./schema";

/**
 * Demo catalogue for Gulf Volt. Real product names on purpose, so live
 * Google Shopping search finds matching listings during the demo.
 * Prices in AED including 5% VAT; costs exclude VAT.
 */
export const SEED_PRODUCTS: NewProduct[] = [
  { sku: "GV-ANK-PC10", name: "Anker PowerCore 10000", category: "Power banks", cost: 62, price: 99.99, stock: 40, minMarginPct: 25, imageUrl: null, description: "Compact 10,000 mAh power bank." },
  { sku: "GV-APL-APP2", name: "Apple AirPods Pro 2", category: "Audio", cost: 690, price: 899.99, stock: 15, minMarginPct: 18, imageUrl: null, description: "Active noise cancelling earbuds with USB-C case." },
  { sku: "GV-SAM-25W", name: "Samsung 25W USB-C Charger", category: "Chargers", cost: 38, price: 64.99, stock: 60, minMarginPct: 30, imageUrl: null, description: "Super Fast Charging wall adapter." },
  { sku: "GV-LOG-MX3S", name: "Logitech MX Master 3S", category: "Accessories", cost: 280, price: 399.99, stock: 20, minMarginPct: 22, imageUrl: null, description: "Quiet-click wireless performance mouse." },
  { sku: "GV-JBL-FLP6", name: "JBL Flip 6", category: "Audio", cost: 310, price: 449.99, stock: 18, minMarginPct: 22, imageUrl: null, description: "Waterproof portable Bluetooth speaker." },
  { sku: "GV-SDK-128", name: "SanDisk Ultra 128GB microSD", category: "Storage", cost: 29, price: 49.99, stock: 100, minMarginPct: 30, imageUrl: null, description: "microSDXC UHS-I card with adapter." },
];

export const SAMPLE_SUPPLIER_EMAIL = `Subject: Price update from Al Noor Electronics Trading

Dear Gulf Volt team,

Please note our new trade prices effective Monday (excl. VAT):

- GV-ANK-PC10 Anker PowerCore 10000: AED 68.00 per unit
- Samsung 25W USB-C Charger: +8%
- JBL Flip 6: AED 295.00 (promotion)
- Xiaomi Redmi Buds 5: AED 110.00

Best regards,
Sales Desk, Al Noor Electronics Trading`;
