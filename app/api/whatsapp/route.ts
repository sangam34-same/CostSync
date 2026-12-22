import { after } from "next/server";
import { isWhatsAppSignature, safeEqual, unauthorized } from "@/lib/auth";
import { env } from "@/lib/env";
import { claimMessage } from "@/lib/processed";
import { processSupplierInput } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // a long price list needs several seconds per product

/** Meta verification handshake. */
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  if (u.get("hub.mode") === "subscribe" && safeEqual(u.get("hub.verify_token"), env("WHATSAPP_VERIFY_TOKEN"))) {
    return new Response(u.get("hub.challenge") ?? "", { status: 200 });
  }
  return unauthorized();
}

type WaMessage = { id: string; from: string; type: string; text?: { body: string } };

/**
 * Text messages only for now. Media would need a WhatsApp access token to download;
 * use Telegram for photos and PDFs in the demo.
 * Only senders listed in WHATSAPP_ALLOWED_NUMBERS (comma-separated, digits only) are accepted.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!isWhatsAppSignature(raw, req.headers.get("x-hub-signature-256"))) return unauthorized();
  const body = JSON.parse(raw);
  const allowed = (env("WHATSAPP_ALLOWED_NUMBERS") ?? "").split(",").map((s) => s.replace(/\D/g, "")).filter(Boolean);
  const messages: WaMessage[] = (body.entry ?? []).flatMap((e: { changes?: { value?: { messages?: WaMessage[] } }[] }) =>
    (e.changes ?? []).flatMap((c) => c.value?.messages ?? []),
  );

  after(async () => {
    for (const m of messages) {
      if (m.type !== "text" || !m.text?.body) continue;
      if (!allowed.includes(m.from.replace(/\D/g, ""))) continue;
      if (!(await claimMessage("whatsapp", m.id))) continue;
      await processSupplierInput({ kind: "text", text: m.text.body }, "WhatsApp");
    }
  });
  return Response.json({ ok: true });
}
