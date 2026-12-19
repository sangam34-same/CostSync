"use client";

import { useRouter } from "next/navigation";

/**
 * The one "back to the previous page" button used on every inner page.
 * Goes back when the visitor came from another page of this site; otherwise (opened directly or
 * from a link elsewhere) it goes to the shop, so the button always does something useful.
 */
export default function BackButton({ fallback = "/", label = "Back" }: { fallback?: string; label?: string }) {
  const router = useRouter();
  function go() {
    const cameFromHere = document.referrer && new URL(document.referrer).origin === window.location.origin;
    if (cameFromHere && window.history.length > 1) router.back();
    else router.push(fallback);
  }
  return (
    <button type="button" className="back-btn" onClick={go} aria-label="Back to the previous page">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{label}</span>
    </button>
  );
}
