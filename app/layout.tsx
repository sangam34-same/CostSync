import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gulf Volt",
  icons: { icon: "/img/gulfvolt-icon.png", apple: "/img/gulfvolt-icon.png" },
  description: "Electronics with prices kept in sync by CostSync",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
