import { describe, expect, it } from "vitest";
import { isQuestion } from "@/lib/ask";
import { believable, hostOf, isMarketplace, mixRegions, pickAddress, pickEmail, pickPhone, rank, sameProduct, supplierList, type Supplier } from "@/lib/supplier-search";

const s = (o: Partial<Supplier>): Supplier => ({ name: "X", site: "x.com", phone: null, email: null, address: null, rating: null, price: null, ...o });
const usd = (amount: number, product = "Wireless Earbuds") => ({ amount, currency: "USD", product });

describe("details are copied from the supplier's site, never guessed", () => {
  it("takes the supplier's own email, not placeholders, images or trackers", () => {
    const html = 'you@company.com logo@2x.png 8c40@sentry.io info@mysite.com <a href="mailto:Sales@Shop.com">';
    expect(pickEmail(html, "shop.com")).toBe("sales@shop.com");
    expect(pickEmail("info@mysite.com 8c40@sentry.io", "shop.com")).toBeNull();
    expect(pickEmail("write to shopdeals@gmail.com", "shop.com")).toBe("shopdeals@gmail.com");
  });
  it("reads phone and address, or nothing", () => {
    expect(pickPhone('<a href="tel:+1%20212-686-2198">')).toBe("+1 212-686-2198");
    expect(pickPhone('tel:!1,text:!1 <a href="tel:">')).toBeNull();
    expect(pickAddress('{"@type":"PostalAddress","streetAddress":"1 Main St","addressLocality":"Austin","postalCode":"78701"}')).toBe("1 Main St, Austin, 78701");
    expect(pickAddress("<p>hello</p>")).toBeNull();
  });
  it("matches the right kind of product", () => {
    expect(sameProduct("Wireless Earbuds", "TF01 Wireless Bluetooth earbuds White")).toBe(true);
    expect(sameProduct("earbuds", "Silicone case for earbuds")).toBe(false);
    expect(sameProduct("Wireless Earbuds", "Wireless Mouse")).toBe(false);
    // Both were real wrong matches found in a trial search.
    expect(sameProduct("Wireless Earbuds", "J5 Universal S4 Wired earbuds for Samsung HTC")).toBe(false);
    expect(sameProduct("Graphics Card", "Synology M2D20 - M.2 NVMe SSD adapter card")).toBe(false);
    expect(sameProduct("Graphics Card", "MSI GeForce RTX 4060 Graphics Card 8GB")).toBe(true);
    expect(sameProduct("Monitor 27 in 4K", "Dell 27 inch 4K UHD Monitor")).toBe(true);
    expect(sameProduct("Monitor 27 in 4K", "Dual Monitor Arm")).toBe(false);
  });
  it("drops prices of another class of product", () => {
    expect(believable(0.89, 37.79)).toBe(false);
    expect(believable(9.89, 37.79)).toBe(true);
    expect(believable(500, 37.79)).toBe(false);
    expect(believable(0.89, null)).toBe(true);
  });
});

it("only opens public supplier websites", () => {
  for (const bad of ["http://127.0.0.1/", "http://localhost/", "https://a.internal/", "ftp://x.com/", "https://x.com:8080/", "nonsense"]) expect(hostOf(bad)).toBeNull();
  expect(hostOf("http://www.KikoWireless.com/x")).toBe("kikowireless.com");
  expect(isMarketplace("electronics.alibaba.com")).toBe(true);
  expect(isMarketplace("targetwholesale.com")).toBe(false);
});

it("puts the cheapest first, compared in one currency", () => {
  const value = (p: { amount: number; currency: string }) => (p.currency === "USD" ? p.amount : p.currency === "AED" ? p.amount * 0.27 : null);
  const order = rank([s({ name: "none", phone: "1" }), s({ name: "no rate", price: { amount: 1, currency: "XYZ", product: "" } }), s({ name: "aed 20", price: { amount: 20, currency: "AED", product: "" } }), s({ name: "usd 9", price: usd(9) })], value).map((x) => x.name);
  expect(order).toEqual(["aed 20", "usd 9", "no rate", "none"]);
});

it("takes turns between countries", () => {
  const list = ["US1", "US2", "US3", "HK1", "AE1"].map((name) => ({ name, region: name.slice(0, 2) }));
  expect(mixRegions(list).map((x) => x.name)).toEqual(["US1", "HK1", "AE1", "US2", "US3"]);
});

it("says what is missing instead of leaving it out", () => {
  const t = supplierList("earbuds", "worldwide", { list: [s({ name: "A & B <i>", phone: "(212) 1", price: usd(9.89) }), s({ name: "C", price: usd(44) }), s({ name: "D" })], online: [{ seller: "Shop", price: 12.5, title: "Wireless Earbuds" }] }, 37.79);
  expect(t).toContain("You pay now: $37.79");
  expect(t).toContain("A &amp; B &lt;i&gt;");
  expect(t).toContain("$9.89");
  expect(t).toContain("$44.00</b> · more than you pay now");
  expect(t).toContain("• $12.50 · Shop");
  expect(t).toContain("Price not listed, ask them");
  expect(t).toContain("✉️ not listed");
  expect(supplierList("earbuds", "Mars", { list: [], online: [] }, null)).toContain("found no supplier I can trust");
});

describe("ways an owner asks for a supplier", () => {
  it.each(["give me the cheap supplier for earbuds", "Give me supplier for 4k monitor", "please find a wholesaler for graphics card in Dubai", "cheap supplier for earbuds", "suppliers for power bank 20000 mah", "I need a supplier for laptops"])("question: %s", (q) => expect(isQuestion(q)).toBe(true));
  it.each(["Best price: earbuds now 43.49", "Please note earbuds now cost 55", "Supplier update: earbuds $43", "Get ready, earbuds up 6%", "Wireless Earbuds 43.49 each"])("supplier message: %s", (q) => expect(isQuestion(q)).toBe(false));
});
