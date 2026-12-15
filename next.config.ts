import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["unpdf"],
  async rewrites() {
    // The Gulf Volt storefront is a static page in public/shop.html; serve it at the root.
    return { beforeFiles: [{ source: "/", destination: "/shop.html" }] };
  },
};

export default nextConfig;
