import type { NewProduct } from "./schema";

/**
 * Gulf Volt demo catalogue: the 36 products of the storefront (public/products.js), photos in public/img.
 * Prices are shelf prices incl. 5% VAT. Costs are demo values (75% of the net price, so every product
 * starts above its 20% minimum margin). unitsPerMonth (sales per month) are demo values too; /impact uses
 * them for the monthly euro figures. Change both in the owner form, or here before seeding.
 */
export const SEED_PRODUCTS: NewProduct[] = [
  {"sku":"ELX-1001","name":"Nova X Smartphone","category":"Phones & wearables","cost":435.71,"price":609.99,"unitsPerMonth":3,"stock":32,"minMarginPct":20,"imageUrl":"/img/01-smartphone.jpg","description":"6.7 in display, 256 GB"},
  {"sku":"ELX-1002","name":"Zephyr 14 Laptop","category":"Computers","cost":664.99,"price":930.99,"unitsPerMonth":3,"stock":39,"minMarginPct":20,"imageUrl":"/img/02-laptop.webp","description":"14 in, 16 GB RAM, 512 GB SSD"},
  {"sku":"ELX-1003","name":"Slate 11 Tablet","category":"Computers","cost":252.14,"price":352.99,"unitsPerMonth":4,"stock":46,"minMarginPct":20,"imageUrl":"/img/03-tablet.webp","description":"10.9 in, 128 GB, Wi-Fi"},
  {"sku":"ELX-1004","name":"Pulse Smartwatch","category":"Phones & wearables","cost":119.28,"price":166.99,"unitsPerMonth":9,"stock":53,"minMarginPct":20,"imageUrl":"/img/04-smartwatch.jpg","description":"AMOLED, GPS, 5-day battery"},
  {"sku":"ELX-1005","name":"Wireless Headphones","category":"Audio","cost":147.14,"price":205.99,"unitsPerMonth":7,"stock":60,"minMarginPct":20,"imageUrl":"/img/05-wireless-headphones.webp","description":"Noise cancelling, 30 h"},
  {"sku":"ELX-1006","name":"Wireless Earbuds","category":"Audio","cost":64.28,"price":89.99,"unitsPerMonth":17,"stock":67,"minMarginPct":20,"imageUrl":"/img/06-wireless-earbuds.jpg","description":"Bluetooth 5.3, charging case"},
  {"sku":"ELX-1007","name":"Smart TV 55 in","category":"TV, camera & video","cost":389.99,"price":545.99,"unitsPerMonth":3,"stock":74,"minMarginPct":20,"imageUrl":"/img/07-smart-tv.jpg","description":"4K, HDR, built-in apps"},
  {"sku":"ELX-1008","name":"Digital Camera","category":"TV, camera & video","cost":481.42,"price":673.99,"unitsPerMonth":3,"stock":81,"minMarginPct":20,"imageUrl":"/img/08-digital-camera.webp","description":"24 MP mirrorless body"},
  {"sku":"ELX-1009","name":"Bluetooth Speaker","category":"Audio","cost":52.85,"price":73.99,"unitsPerMonth":20,"stock":28,"minMarginPct":20,"imageUrl":"/img/09-bluetooth-speaker.webp","description":"Waterproof, 12 h playtime"},
  {"sku":"ELX-1010","name":"Mechanical Keyboard","category":"Computers","cost":59.99,"price":83.99,"unitsPerMonth":18,"stock":35,"minMarginPct":20,"imageUrl":"/img/10-mechanical-keyboard.webp","description":"Hot-swap switches, RGB"},
  {"sku":"ELX-1011","name":"Wireless Mouse","category":"Computers","cost":19.99,"price":27.99,"unitsPerMonth":54,"stock":42,"minMarginPct":20,"imageUrl":"/img/11-wireless-mouse.jpg","description":"Ergonomic, 2.4 GHz"},
  {"sku":"ELX-1012","name":"Monitor 27 in 4K","category":"Computers","cost":263.56,"price":368.99,"unitsPerMonth":4,"stock":49,"minMarginPct":20,"imageUrl":"/img/12-computer-monitor.png","description":"IPS, 60 Hz, USB-C"},
  {"sku":"ELX-1013","name":"Gaming Console","category":"Gaming","cost":401.42,"price":561.99,"unitsPerMonth":3,"stock":56,"minMarginPct":20,"imageUrl":"/img/13-gaming-console.jpg","description":"1 TB, 4K gaming"},
  {"sku":"ELX-1014","name":"Camera Drone","category":"TV, camera & video","cost":344.28,"price":481.99,"unitsPerMonth":3,"stock":63,"minMarginPct":20,"imageUrl":"/img/14-drone.jpg","description":"4K video, 30 min flight"},
  {"sku":"ELX-1015","name":"Wireless Printer","category":"Computers","cost":119.28,"price":166.99,"unitsPerMonth":9,"stock":70,"minMarginPct":20,"imageUrl":"/img/15-printer.webp","description":"All-in-one, duplex"},
  {"sku":"ELX-1016","name":"Wi-Fi 6 Router","category":"Networking & power","cost":64.28,"price":89.99,"unitsPerMonth":17,"stock":77,"minMarginPct":20,"imageUrl":"/img/16-wifi-router.jpg","description":"Dual band, 4 antennas"},
  {"sku":"ELX-1017","name":"Power Bank 20000 mAh","category":"Networking & power","cost":25.71,"price":35.99,"unitsPerMonth":42,"stock":84,"minMarginPct":20,"imageUrl":"/img/17-power-bank.jpg","description":"65 W fast charge"},
  {"sku":"ELX-1018","name":"Smart Speaker","category":"Smart home","cost":46.42,"price":64.99,"unitsPerMonth":23,"stock":31,"minMarginPct":20,"imageUrl":"/img/18-smart-speaker.jpg","description":"Voice assistant, room fill sound"},
  {"sku":"ELX-1019","name":"Full HD Webcam","category":"Computers","cost":34.99,"price":48.99,"unitsPerMonth":31,"stock":38,"minMarginPct":20,"imageUrl":"/img/19-webcam.webp","description":"1080p, auto focus, mic"},
  {"sku":"ELX-1020","name":"External Hard Drive 2 TB","category":"PC parts & storage","cost":59.99,"price":83.99,"unitsPerMonth":18,"stock":45,"minMarginPct":20,"imageUrl":"/img/20-external-hard-drive.jpg","description":"USB 3.0 portable"},
  {"sku":"ELX-1021","name":"SSD 1 TB","category":"PC parts & storage","cost":75.71,"price":105.99,"unitsPerMonth":14,"stock":52,"minMarginPct":20,"imageUrl":"/img/21-ssd-drive.jpg","description":"NVMe, 3500 MB/s read"},
  {"sku":"ELX-1022","name":"Graphics Card","category":"PC parts & storage","cost":664.99,"price":930.99,"unitsPerMonth":3,"stock":59,"minMarginPct":20,"imageUrl":"/img/22-graphics-card.webp","description":"12 GB, triple fan"},
  {"sku":"ELX-1023","name":"CPU Processor","category":"PC parts & storage","cost":287.14,"price":401.99,"unitsPerMonth":4,"stock":66,"minMarginPct":20,"imageUrl":"/img/23-cpu-processor.png","description":"8 cores, 16 threads"},
  {"sku":"ELX-1024","name":"Motherboard","category":"PC parts & storage","cost":179.28,"price":250.99,"unitsPerMonth":6,"stock":73,"minMarginPct":20,"imageUrl":"/img/24-motherboard.jpg","description":"ATX, DDR5, Wi-Fi"},
  {"sku":"ELX-1025","name":"RAM 32 GB Kit","category":"PC parts & storage","cost":96.42,"price":134.99,"unitsPerMonth":11,"stock":80,"minMarginPct":20,"imageUrl":"/img/25-ram-memory.webp","description":"2 x 16 GB DDR5 6000"},
  {"sku":"ELX-1026","name":"Phone Charger 30 W","category":"Networking & power","cost":14.99,"price":20.99,"unitsPerMonth":60,"stock":27,"minMarginPct":20,"imageUrl":"/img/26-phone-charger.webp","description":"USB-C fast charger"},
  {"sku":"ELX-1027","name":"VR Headset","category":"Gaming","cost":298.56,"price":417.99,"unitsPerMonth":4,"stock":34,"minMarginPct":20,"imageUrl":"/img/27-vr-headset.jpg","description":"Standalone, 128 GB"},
  {"sku":"ELX-1028","name":"Fitness Tracker","category":"Phones & wearables","cost":43.56,"price":60.99,"unitsPerMonth":25,"stock":41,"minMarginPct":20,"imageUrl":"/img/28-fitness-tracker.jpg","description":"Heart rate, sleep, 14 days"},
  {"sku":"ELX-1029","name":"Projector","category":"TV, camera & video","cost":240.71,"price":336.99,"unitsPerMonth":4,"stock":48,"minMarginPct":20,"imageUrl":"/img/29-projector.webp","description":"Full HD, 3000 lumens"},
  {"sku":"ELX-1030","name":"Soundbar","category":"Audio","cost":179.28,"price":250.99,"unitsPerMonth":6,"stock":55,"minMarginPct":20,"imageUrl":"/img/30-soundbar.jpg","description":"2.1 channel with subwoofer"},
  {"sku":"ELX-1031","name":"Game Controller","category":"Gaming","cost":48.56,"price":67.99,"unitsPerMonth":22,"stock":62,"minMarginPct":20,"imageUrl":"/img/31-game-controller.webp","description":"Wireless, 40 h battery"},
  {"sku":"ELX-1032","name":"Robot Vacuum Cleaner","category":"Smart home","cost":252.14,"price":352.99,"unitsPerMonth":4,"stock":69,"minMarginPct":20,"imageUrl":"/img/32-robot-vacuum-cleaner.jpg","description":"Mapping, app control"},
  {"sku":"ELX-1033","name":"Electric Kettle","category":"Smart home","cost":22.14,"price":30.99,"unitsPerMonth":48,"stock":76,"minMarginPct":20,"imageUrl":"/img/33-electric-kettle.webp","description":"1.7 L, temperature control"},
  {"sku":"ELX-1034","name":"Smart Doorbell","category":"Smart home","cost":75.71,"price":105.99,"unitsPerMonth":14,"stock":83,"minMarginPct":20,"imageUrl":"/img/34-smart-doorbell.png","description":"1080p video, night vision"},
  {"sku":"ELX-1035","name":"Air Conditioner 1.5 Ton","category":"Smart home","cost":332.85,"price":465.99,"unitsPerMonth":3,"stock":30,"minMarginPct":20,"imageUrl":"/img/35-air-conditioner.webp","description":"Inverter, split unit"},
  {"sku":"ELX-1036","name":"Microwave Oven","category":"Smart home","cost":87.14,"price":121.99,"unitsPerMonth":12,"stock":37,"minMarginPct":20,"imageUrl":"/img/36-microwave-oven.jpg","description":"25 L, grill function"},
];

/** Used by the "Run sample supplier email" button. Prices in EUR so it works without FX_RATES. */
export const SAMPLE_SUPPLIER_EMAIL = `Subject: Price update from Al Noor Electronics Trading
From: sales@alnoortrading.ae

Dear Gulf Volt team,

Please note our new trade prices effective Monday (excl. VAT, in EUR):

- ELX-1001 Nova X Smartphone: EUR 470.00 per unit (was EUR 435.70)
- ELX-1006 Wireless Earbuds: +8%
- ELX-1017 Power Bank 20000 mAh: now EUR 22.50
- Lumen Ring Light 18 in: EUR 31.00

Best regards,
Sales Desk, Al Noor Electronics Trading`;
