"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Re-renders the server page every `seconds`, so the numbers move during a live demo. */
export default function AutoRefresh({ seconds = 20, renderedAt }: { seconds?: number; renderedAt: string }) {
  const router = useRouter();
  const [time, setTime] = useState("");
  useEffect(() => {
    setTime(new Date(renderedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  }, [renderedAt]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return <span suppressHydrationWarning>{time ? `updated ${time}` : "live"}</span>;
}
