import type { Metadata } from "next";

export const metadata: Metadata = { title: "CostSync · Owner panel", robots: { index: false } };

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
