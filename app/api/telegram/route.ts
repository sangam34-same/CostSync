import { after } from "next/server";
import { isOwnerChat, isTelegram, unauthorized } from "@/lib/auth";
import { claimMessage } from "@/lib/processed";
import { decide, processSupplierInput } from "@/lib/pipeline";
import { BUTTON_CODES, answerCallback, downloadFile, sendOwner } from "@/lib/telegram";
import { DECISION_LABEL } from "@/lib/decisions";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type TgUser = { id: number; username?: string; first_name?: string };
type TgMessage = {
  message_id: number;
  chat: { id: number };
  from?: TgUser;
  text?: string;
  caption?: string;
  photo?: { file_id: string; file_size?: number; width: number }[];
  document?: { file_id: string; mime_type?: string; file_name?: string };
};
type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; data?: string; from: TgUser; message?: TgMessage };
};

const HELP =
  "Send me a supplier price update as text, a photo of a bill, or a PDF. " +
  "I will propose new prices and wait for you to pick Pass on, Split, Absorb or Reject.";

/** Telegram webhook. Answers 200 at once; the work continues in after(). */
export async function POST(req: Request) {
  if (!isTelegram(req)) return unauthorized();
  const update = (await req.json().catch(() => null)) as TgUpdate | null;
  if (!update?.update_id) return Response.json({ ok: true });

  after(async () => {
    try {
      if (!(await claimMessage("telegram", String(update.update_id)))) return;
      await handle(update);
    } catch (e) {
      console.error("telegram update failed", e);
      await audit("telegram_error", "system", { update_id: update.update_id, error: String(e) });
    }
  });
  return Response.json({ ok: true });
}

async function handle(update: TgUpdate) {
  const cb = update.callback_query;
  if (cb) {
    if (!isOwnerChat(cb.message?.chat.id)) {
      await answerCallback(cb.id, "Only the shop owner can decide.");
      return;
    }
    const m = cb.data?.match(/^(pa|ap|sp|ab|rj):([A-Za-z0-9_-]{4,32})$/);
    if (!m) return answerCallback(cb.id, "Unknown button.");
    const action = BUTTON_CODES[m[1] as keyof typeof BUTTON_CODES];
    const actor = cb.from.username ? `@${cb.from.username}` : cb.from.first_name ?? "owner";
    const res = await decide(m[2], action, actor);
    if (res.ok) return answerCallback(cb.id, action === "reject" ? "Rejected. Nothing changed." : `${DECISION_LABEL[action]}: done.`);
    const why = res.reason === "already_decided" ? `Already ${res.status}.` : res.reason === "expired" ? "This proposal expired." : "Not found.";
    return answerCallback(cb.id, why);
  }

  const msg = update.message;
  if (!msg) return;
  // Only the owner chat may feed the pipeline.
  if (!isOwnerChat(msg.chat.id)) return;

  if (msg.photo?.length) {
    const largest = [...msg.photo].sort((a, b) => (b.file_size ?? b.width) - (a.file_size ?? a.width))[0];
    const { base64 } = await downloadFile(largest.file_id);
    await sendOwner("📷 Reading the bill photo…");
    await processSupplierInput({ kind: "image", base64, mime: "image/jpeg" }, "Telegram photo");
    return;
  }

  if (msg.document) {
    const mime = (msg.document.mime_type ?? "").toLowerCase();
    const name = (msg.document.file_name ?? "").toLowerCase();
    if (mime === "application/pdf" || name.endsWith(".pdf")) {
      const { base64 } = await downloadFile(msg.document.file_id);
      await sendOwner("📄 Reading the PDF…");
      await processSupplierInput({ kind: "pdf", base64 }, "Telegram PDF");
    } else if (mime.startsWith("image/")) {
      const { base64 } = await downloadFile(msg.document.file_id);
      await processSupplierInput({ kind: "image", base64, mime }, "Telegram image file");
    } else {
      await sendOwner("I can read text, photos and PDFs. That file type is not supported.");
    }
    return;
  }

  const text = (msg.text ?? "").trim();
  if (!text || text.startsWith("/start") || text.startsWith("/help")) {
    await sendOwner(HELP);
    return;
  }
  await processSupplierInput({ kind: "text", text }, "Telegram text");
}
