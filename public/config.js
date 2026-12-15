// Gulf Volt shop settings. The shop and the CostSync API are one app, so paths are on the same domain.
window.COSTSYNC = {
  apiBase: '/api/store',                 // same app, no separate server address needed
  productsPath: '/products',             // GET: live prices and stock
  historyPath: '/history',               // GET: owner decision history (no costs or margins)
  productSavePath: '/product-save',      // POST: owner adds or edits a product (needs the owner key)
  orderPath: '/order',                   // POST: place an order
  controlPanel: '/owner',                // CostSync owner panel: approve, check email, audit log
  currency: '€',                    // shop currency symbol; keep in step with CURRENCY in the app settings
  refreshSeconds: 20                     // how often the shop checks for new approved prices
};
