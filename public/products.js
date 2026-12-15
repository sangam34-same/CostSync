// Product catalogue shown by the shop: names, photos and specs.
// Live prices and stock come from the CostSync API (/api/store/products). The prices below are only the offline fallback.
window.PRODUCTS = [
 {
  "sku": "ELX-1001",
  "name": "Nova X Smartphone",
  "img": "img/01-smartphone.jpg",
  "cat": "Phones & wearables",
  "spec": "6.7 in display, 256 GB",
  "price": 609.99,
  "stock": 32
 },
 {
  "sku": "ELX-1002",
  "name": "Zephyr 14 Laptop",
  "img": "img/02-laptop.webp",
  "cat": "Computers",
  "spec": "14 in, 16 GB RAM, 512 GB SSD",
  "price": 930.99,
  "stock": 39
 },
 {
  "sku": "ELX-1003",
  "name": "Slate 11 Tablet",
  "img": "img/03-tablet.webp",
  "cat": "Computers",
  "spec": "10.9 in, 128 GB, Wi-Fi",
  "price": 352.99,
  "stock": 46
 },
 {
  "sku": "ELX-1004",
  "name": "Pulse Smartwatch",
  "img": "img/04-smartwatch.jpg",
  "cat": "Phones & wearables",
  "spec": "AMOLED, GPS, 5-day battery",
  "price": 166.99,
  "stock": 53
 },
 {
  "sku": "ELX-1005",
  "name": "Wireless Headphones",
  "img": "img/05-wireless-headphones.webp",
  "cat": "Audio",
  "spec": "Noise cancelling, 30 h",
  "price": 205.99,
  "stock": 60
 },
 {
  "sku": "ELX-1006",
  "name": "Wireless Earbuds",
  "img": "img/06-wireless-earbuds.jpg",
  "cat": "Audio",
  "spec": "Bluetooth 5.3, charging case",
  "price": 89.99,
  "stock": 67
 },
 {
  "sku": "ELX-1007",
  "name": "Smart TV 55 in",
  "img": "img/07-smart-tv.jpg",
  "cat": "TV, camera & video",
  "spec": "4K, HDR, built-in apps",
  "price": 545.99,
  "stock": 74
 },
 {
  "sku": "ELX-1008",
  "name": "Digital Camera",
  "img": "img/08-digital-camera.webp",
  "cat": "TV, camera & video",
  "spec": "24 MP mirrorless body",
  "price": 673.99,
  "stock": 81
 },
 {
  "sku": "ELX-1009",
  "name": "Bluetooth Speaker",
  "img": "img/09-bluetooth-speaker.webp",
  "cat": "Audio",
  "spec": "Waterproof, 12 h playtime",
  "price": 73.99,
  "stock": 28
 },
 {
  "sku": "ELX-1010",
  "name": "Mechanical Keyboard",
  "img": "img/10-mechanical-keyboard.webp",
  "cat": "Computers",
  "spec": "Hot-swap switches, RGB",
  "price": 83.99,
  "stock": 35
 },
 {
  "sku": "ELX-1011",
  "name": "Wireless Mouse",
  "img": "img/11-wireless-mouse.jpg",
  "cat": "Computers",
  "spec": "Ergonomic, 2.4 GHz",
  "price": 27.99,
  "stock": 42
 },
 {
  "sku": "ELX-1012",
  "name": "Monitor 27 in 4K",
  "img": "img/12-computer-monitor.png",
  "cat": "Computers",
  "spec": "IPS, 60 Hz, USB-C",
  "price": 368.99,
  "stock": 49
 },
 {
  "sku": "ELX-1013",
  "name": "Gaming Console",
  "img": "img/13-gaming-console.jpg",
  "cat": "Gaming",
  "spec": "1 TB, 4K gaming",
  "price": 561.99,
  "stock": 56
 },
 {
  "sku": "ELX-1014",
  "name": "Camera Drone",
  "img": "img/14-drone.jpg",
  "cat": "TV, camera & video",
  "spec": "4K video, 30 min flight",
  "price": 481.99,
  "stock": 63
 },
 {
  "sku": "ELX-1015",
  "name": "Wireless Printer",
  "img": "img/15-printer.webp",
  "cat": "Computers",
  "spec": "All-in-one, duplex",
  "price": 166.99,
  "stock": 70
 },
 {
  "sku": "ELX-1016",
  "name": "Wi-Fi 6 Router",
  "img": "img/16-wifi-router.jpg",
  "cat": "Networking & power",
  "spec": "Dual band, 4 antennas",
  "price": 89.99,
  "stock": 77
 },
 {
  "sku": "ELX-1017",
  "name": "Power Bank 20000 mAh",
  "img": "img/17-power-bank.jpg",
  "cat": "Networking & power",
  "spec": "65 W fast charge",
  "price": 35.99,
  "stock": 84
 },
 {
  "sku": "ELX-1018",
  "name": "Smart Speaker",
  "img": "img/18-smart-speaker.jpg",
  "cat": "Smart home",
  "spec": "Voice assistant, room fill sound",
  "price": 64.99,
  "stock": 31
 },
 {
  "sku": "ELX-1019",
  "name": "Full HD Webcam",
  "img": "img/19-webcam.webp",
  "cat": "Computers",
  "spec": "1080p, auto focus, mic",
  "price": 48.99,
  "stock": 38
 },
 {
  "sku": "ELX-1020",
  "name": "External Hard Drive 2 TB",
  "img": "img/20-external-hard-drive.jpg",
  "cat": "PC parts & storage",
  "spec": "USB 3.0 portable",
  "price": 83.99,
  "stock": 45
 },
 {
  "sku": "ELX-1021",
  "name": "SSD 1 TB",
  "img": "img/21-ssd-drive.jpg",
  "cat": "PC parts & storage",
  "spec": "NVMe, 3500 MB/s read",
  "price": 105.99,
  "stock": 52
 },
 {
  "sku": "ELX-1022",
  "name": "Graphics Card",
  "img": "img/22-graphics-card.webp",
  "cat": "PC parts & storage",
  "spec": "12 GB, triple fan",
  "price": 930.99,
  "stock": 59
 },
 {
  "sku": "ELX-1023",
  "name": "CPU Processor",
  "img": "img/23-cpu-processor.png",
  "cat": "PC parts & storage",
  "spec": "8 cores, 16 threads",
  "price": 401.99,
  "stock": 66
 },
 {
  "sku": "ELX-1024",
  "name": "Motherboard",
  "img": "img/24-motherboard.jpg",
  "cat": "PC parts & storage",
  "spec": "ATX, DDR5, Wi-Fi",
  "price": 250.99,
  "stock": 73
 },
 {
  "sku": "ELX-1025",
  "name": "RAM 32 GB Kit",
  "img": "img/25-ram-memory.webp",
  "cat": "PC parts & storage",
  "spec": "2 x 16 GB DDR5 6000",
  "price": 134.99,
  "stock": 80
 },
 {
  "sku": "ELX-1026",
  "name": "Phone Charger 30 W",
  "img": "img/26-phone-charger.webp",
  "cat": "Networking & power",
  "spec": "USB-C fast charger",
  "price": 20.99,
  "stock": 27
 },
 {
  "sku": "ELX-1027",
  "name": "VR Headset",
  "img": "img/27-vr-headset.jpg",
  "cat": "Gaming",
  "spec": "Standalone, 128 GB",
  "price": 417.99,
  "stock": 34
 },
 {
  "sku": "ELX-1028",
  "name": "Fitness Tracker",
  "img": "img/28-fitness-tracker.jpg",
  "cat": "Phones & wearables",
  "spec": "Heart rate, sleep, 14 days",
  "price": 60.99,
  "stock": 41
 },
 {
  "sku": "ELX-1029",
  "name": "Projector",
  "img": "img/29-projector.webp",
  "cat": "TV, camera & video",
  "spec": "Full HD, 3000 lumens",
  "price": 336.99,
  "stock": 48
 },
 {
  "sku": "ELX-1030",
  "name": "Soundbar",
  "img": "img/30-soundbar.jpg",
  "cat": "Audio",
  "spec": "2.1 channel with subwoofer",
  "price": 250.99,
  "stock": 55
 },
 {
  "sku": "ELX-1031",
  "name": "Game Controller",
  "img": "img/31-game-controller.webp",
  "cat": "Gaming",
  "spec": "Wireless, 40 h battery",
  "price": 67.99,
  "stock": 62
 },
 {
  "sku": "ELX-1032",
  "name": "Robot Vacuum Cleaner",
  "img": "img/32-robot-vacuum-cleaner.jpg",
  "cat": "Smart home",
  "spec": "Mapping, app control",
  "price": 352.99,
  "stock": 69
 },
 {
  "sku": "ELX-1033",
  "name": "Electric Kettle",
  "img": "img/33-electric-kettle.webp",
  "cat": "Smart home",
  "spec": "1.7 L, temperature control",
  "price": 30.99,
  "stock": 76
 },
 {
  "sku": "ELX-1034",
  "name": "Smart Doorbell",
  "img": "img/34-smart-doorbell.png",
  "cat": "Smart home",
  "spec": "1080p video, night vision",
  "price": 105.99,
  "stock": 83
 },
 {
  "sku": "ELX-1035",
  "name": "Air Conditioner 1.5 Ton",
  "img": "img/35-air-conditioner.webp",
  "cat": "Smart home",
  "spec": "Inverter, split unit",
  "price": 465.99,
  "stock": 30
 },
 {
  "sku": "ELX-1036",
  "name": "Microwave Oven",
  "img": "img/36-microwave-oven.jpg",
  "cat": "Smart home",
  "spec": "25 L, grill function",
  "price": 121.99,
  "stock": 37
 }
];
