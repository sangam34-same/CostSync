// Gulf Volt shop settings. The shop and the CostSync API are one app, so paths are on the same domain.
window.COSTSYNC = {
  apiBase: '/api/store',                 // same app, no separate server address needed
  productsPath: '/products',             // GET: live prices and stock
  historyPath: '/history',               // GET: owner decision history (no costs or margins)
  productSavePath: '/product-save',      // POST: owner adds or edits a product (needs the owner key)
  orderPath: '/order',                   // POST: place an order
  controlPanel: '/owner',                // CostSync owner panel: approve, check email, audit log
  currency: '$',                    // shop currency symbol; keep in step with CURRENCY in the app settings
  refreshSeconds: 20,                    // how often the shop checks for new approved prices
  freeDeliveryOver: 75,                  // shown in the offer banner; keep in step with FREE_DELIVERY_OVER
  // Seasonal offer banner. The code must also be listed in the COUPONS setting (e.g. XMAS10:10).
  // The banner shows itself only until 'ends' (UTC), then the normal hero returns.
  promo: {
    eyebrow: 'Christmas Sale',
    code: 'XMAS10',                       // fallback; each visit gets its own one-time code from the server
    pct: 10,
    ends: '2026-12-27T00:00:00Z',
    // Product posters shown after the offer card. 'title' may use <em> for the gold words.
    posters: [
      { theme: 'emerald', eyebrow: 'Gift guide · Audio', title: 'The gift of <em>great sound.</em>',
        text: 'Noise-cancelling headphones, true wireless earbuds and room-filling speakers for everyone on your list.',
        skus: ['ELX-1005', 'ELX-1006', 'ELX-1009'], cat: 'Audio', cta: 'Shop audio' },
      { theme: 'wine', eyebrow: 'Gift guide · Work & create', title: 'Upgrade the <em>home office.</em>',
        text: 'Laptops, tablets and 4K monitors for the year ahead, priced live and fairly by CostSync.',
        skus: ['ELX-1002', 'ELX-1003', 'ELX-1012'], cat: 'Computers', cta: 'Shop computers' },
      { theme: 'violet', eyebrow: 'Gift guide · Play & capture', title: 'Holiday nights, <em>levelled up.</em>',
        text: 'Consoles, drones and cameras for the moments worth keeping this season.',
        skus: ['ELX-1013', 'ELX-1014', 'ELX-1008'], cat: 'Gaming', cta: 'Shop gaming' }
    ],
    // Shown when no sale is running (no discount is promised).
    everyday: [
      { theme: 'violet', eyebrow: 'Live prices by CostSync', title: 'Fair prices, <em>updated live.</em>',
        text: 'When a supplier changes a cost, our AI agent works out a fair price, the shop owner approves it, and it appears here within seconds.',
        skus: ['ELX-1022', 'ELX-1031', 'ELX-1016'], cat: 'All', cta: 'Shop everything' },
      { theme: 'emerald', eyebrow: 'Audio', title: 'Hear every <em>detail.</em>',
        text: 'Noise-cancelling headphones, true wireless earbuds and room-filling speakers.',
        skus: ['ELX-1005', 'ELX-1006', 'ELX-1009'], cat: 'Audio', cta: 'Shop audio' },
      { theme: 'wine', eyebrow: 'Work and create', title: 'Upgrade the <em>home office.</em>',
        text: 'Laptops, tablets and 4K monitors for the year ahead.',
        skus: ['ELX-1002', 'ELX-1003', 'ELX-1012'], cat: 'Computers', cta: 'Shop computers' }
    ]
  }
};
