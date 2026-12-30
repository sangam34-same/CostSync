import type { NextConfig } from "next";

// The same list is in public/_headers, which Cloudflare uses for the static files.
const SECURITY = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["imapflow", "mailparser"],
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY }];
  },
  async rewrites() {
    // The Gulf Volt storefront is a static page in public/shop.html; serve it at the root.
    return { beforeFiles: [{ source: "/", destination: "/shop.html" }] };
  },
};

export default nextConfig;
