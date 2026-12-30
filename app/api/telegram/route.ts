import { after } from "next/server";
import { isOwnerChat, isTelegram, unauthorized } from "@/lib/auth";
import { claimMessage } from "@/lib/processed";
import { applyDecision, foundNothing, processSupplierInput, refreshDecidedCard } from "@/lib/pipeline";
import { BUTTON_CODES, answerCallback, downloadFile, money, sendOwner } from "@/lib/telegram";
import { audit } from "@/lib/audit";
import { HELP_TEXT, askAgent, isQuestion } from "@/lib/ask";
import { addJudge, codeMatches, isJudgeChat, joinCode, removeJudge } from "@/lib/judges";
import { escapeHtml } from "@/lib/telegram";
import { MAX_FILE_BYTES, billFile } from "@/lib/bill-file";

export const dynamic = "force-dynamic";
/** Open shop pages look for new prices every two seconds. Telegram waits this long, so the shop shows the price first. */
const SHOP_FIRST_MS = 3_500;

export const maxDuration = 300; // a long price list needs several seconds per product

type TgUser = { id: number; username?: string; first_name?: string };
type TgMessage = {
  message_id: number;
  chat: { id: number; type?: string };
  from?: TgUser;
  text?: string;
  caption?: string;
  photo?: { file_id: string; file_size?: number; width: number }[];
  document?: { file_id: string; mime_type?: string; file_name?: string; file_size?: number };
};
type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; data?: string; from: TgUser; message?: TgMessage };
};

const HELP =
  "Got a paper bill? Send me a clear photo of it. You can also send a PDF bill, or type the supplier price update. " +
  "I will propose new prices and wait for you to tap Approve, Split, Keep or Decline.\n\n" +
  "You can also ask me about your shop, for example: <i>Which products make the least profit?</i>";

/**
 * Telegram webhook. The work is finished before answering: Cloudflare stops background work 30
 * seconds after the reply, which would cut off a slow bill photo. after() keeps it going if
 * Telegram hangs up first. A repeat delivery of the same message is ignored (claimMessage).
 */
export async function POST(req: Request) {
  if (!isTelegram(req)) return unauthorized();
  const update = (await req.json().catch(() => null)) as TgUpdate | null;
  if (!update?.update_id) return Response.json({ ok: true });

  const work = (async () => {
    try {
      if (!(await claimMessage("telegram", String(update.update_id)))) return;
      await handle(update);
    } catch (e) {
      console.error("telegram update failed", e);
      await audit("telegram_error", "system", { update_id: update.update_id, error: String(e) });
      // The message is already marked as handled, so say it failed instead of staying silent.
      const chat = update.message?.chat.id;
      if (chat !== undefined && (isOwnerChat(chat) || (await isJudgeChat(chat)))) {
        await sendOwner("⚠️ Something went wrong with that message. Nothing was changed. Please send it again.", {}, chat).catch(() => {});
      }
    }
  })();
  after(() => work);
  await work;
  return Response.json({ ok: true });
}

async function handle(update: TgUpdate) {
  const cb = update.callback_query;
  if (cb) {
    const chat = cb.message?.chat.id;
    const judge = !isOwnerChat(chat) && (await isJudgeChat(chat));
    if (!isOwnerChat(chat) && !judge) {
      await answerCallback(cb.id, "Only the shop owner or a demo judge can decide.");
      return;
    }
    const m = cb.data?.match(/^(pa|ap|mk|sp|ab|rj):([A-Za-z0-9_-]{4,32})$/);
    if (!m) return answerCallback(cb.id, "Unknown button.");
    const action = BUTTON_CODES[m[1] as keyof typeof BUTTON_CODES];
    const who = cb.from.username ? `@${cb.from.username}` : cb.from.first_name ?? (judge ? "judge" : "owner");
    const actor = judge ? `judge ${who}` : who;
    // 1) save the decision (the shop price changes), 2) answer the tap so its button stops loading,
    // 3) give open shop pages time to show the new price, 4) only then send the receipt and the notice.
    const res = await applyDecision(m[2], action, actor);
    if (res.ok) {
      const price = res.row.finalPrice != null ? ` · ${money(res.row.finalPrice)}` : "";
      const done = { pass: "Approved", market: "Market price approved", split: "Split approved", absorb: "Price kept", reject: "Declined · nothing changed" }[action];
      await answerCallback(cb.id, action === "reject" ? done : `✓ ${done}${price} · updating the shop`);
      if (action !== "reject" && res.row.finalPrice != null && Math.abs(res.row.finalPrice - res.row.oldPrice) >= 0.005) {
        await new Promise((next) => setTimeout(next, SHOP_FIRST_MS));
      }
      await refreshDecidedCard(res, action, actor);
      return;
    }
    const why = res.reason === "already_decided" ? `Already ${res.status}.` : res.reason === "expired" ? "This proposal expired." : "Not found.";
    return answerCallback(cb.id, why);
  }

  const msg = update.message;
  if (!msg) return;
  // The owner chat feeds the pipeline; everyone else can only join as a demo judge.
  if (!isOwnerChat(msg.chat.id)) return handleGuest(msg);

  return feedPipeline(msg, msg.chat.id);
}

/** Text, photo or PDF from the owner or a judge goes to the pipeline; replies go to that chat. */
async function feedPipeline(msg: TgMessage, chat: number) {
  if (msg.photo?.length) {
    const largest = [...msg.photo].sort((a, b) => (b.file_size ?? b.width) - (a.file_size ?? a.width))[0];
    const { base64 } = await downloadFile(largest.file_id);
    await sendOwner("📷 Reading the bill photo…", {}, chat);
    await processSupplierInput({ kind: "image", base64, mime: "image/jpeg" }, "Telegram photo", chat);
    return;
  }

  if (msg.document) {
    const file = billFile(msg.document.mime_type, msg.document.file_name);
    if (!file) return void (await sendOwner("I can read text, photos and PDFs. That file type is not supported.", {}, chat));
    if ((msg.document.file_size ?? 0) > MAX_FILE_BYTES) {
      return void (await sendOwner("That file is too big for me. Please send one under 15 MB, or a photo of the bill.", {}, chat));
    }
    const { base64 } = await downloadFile(msg.document.file_id);
    await sendOwner(file.kind === "pdf" ? "📄 Reading the PDF bill…" : "📷 Reading the bill photo…", {}, chat);
    await processSupplierInput({ ...file, base64 }, file.kind === "pdf" ? "Telegram PDF" : "Telegram image file", chat);
    return;
  }

  const text = (msg.text ?? "").trim();
  if (!text || text.startsWith("/start") || text.startsWith("/help")) {
    await sendOwner(HELP, {}, chat);
    return;
  }
  const searching = (item: string) => sendOwner(`🔎 Searching the market for <b>${escapeHtml(item)}</b> suppliers. This takes about 15 seconds…`, {}, chat);
  if (isQuestion(text)) {
    await sendOwner(await askAgent(text, searching), {}, chat);
    return;
  }
  // Slash commands are never supplier messages. /join is for judges, not for the owner chat.
  if (text.startsWith("/")) {
    await sendOwner(/^\/(join|leave)/i.test(text)
      ? "You are the shop owner, so you already have full access. /join is for judges: they send it from their own Telegram account."
      : "I do not know that command. Send a supplier price update as text, a photo or a PDF.", {}, chat);
    return;
  }
  // No price in it: it may be a question asked in other words, so try to answer instead of stopping there.
  const read = await processSupplierInput({ kind: "text", text }, "Telegram text", chat, { quiet: true });
  if (!foundNothing(read)) return;
  const reply = await askAgent(text.slice(0, 300), searching);
  await sendOwner(reply === HELP_TEXT ? `I found no supplier price in that message, so nothing was changed.\n\n${HELP_TEXT}` : reply, {}, chat);
}

const JUDGE_HELP =
  "You have the same powers as the shop owner here. Approval cards arrive as supplier prices change: tap Approve, Split, Keep or Decline. " +
  "You can also send a supplier price update as text (for example: <i>Wireless Headphones now costs 55 each</i>), a photo of a bill or a PDF, or ask a question such as <i>Which products make the least profit?</i> " +
  "Send /leave to stop.";

const minuteBucket = () => String(Math.floor(Date.now() / 60_000));

/** Messages from anyone but the owner: /join CODE, /leave, and (for judges) a supplier text. */
async function handleGuest(msg: TgMessage) {
  if (msg.chat.type && msg.chat.type !== "private") return;
  const chat = msg.chat.id;
  const text = (msg.text ?? "").trim();
  const name = msg.from?.username ? `@${msg.from.username}` : msg.from?.first_name ?? "judge";
  const reply = (t: string) => sendOwner(t, {}, chat);

  if (/^\/join(@\w+)?(\s|$)/i.test(text)) {
    if (!(await claimMessage("join-try", `${chat}:${minuteBucket()}`))) return void (await reply("Please wait a minute before trying again."));
    if (!joinCode()) return void (await reply("Judge access is not switched on."));
    const code = text.replace(/^\/join(@\w+)?\s*/i, "");
    if (!codeMatches(code)) return void (await reply("That code is not right. Check it and send: /join CODE"));
    const r = await addJudge(chat, name);
    if (r === "full") return void (await reply("Sorry, the demo is full."));
    if (r === "added") {
      await audit("judge_joined", name, { chat_id: chat });
      await sendOwner(`🧑‍⚖️ ${escapeHtml(name)} joined as a demo judge.`);
    }
    return void (await reply("✅ You are in. " + JUDGE_HELP));
  }
  if (/^\/leave/i.test(text)) {
    await removeJudge(chat);
    return void (await reply("You left the demo. Send /join CODE to come back."));
  }
  if (!(await isJudgeChat(chat))) return void (await reply("This is the Gulf Volt pricing agent. If you are a demo judge, send: /join CODE"));

  if (text.startsWith("/") && !isQuestion(text)) return void (await reply(JUDGE_HELP));
  await audit("judge_message", name, { chat_id: chat });
  await feedPipeline(msg, chat);
}
