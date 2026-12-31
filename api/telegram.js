import { timingSafeEqual } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { runJob } from "../lib/job.js";
import { intake, pressButton, sendStatus, takeFile } from "../lib/own.js";
import { route } from "../lib/route.js";
import { creditsLine } from "../lib/supadata.js";
import { sendText, webhookSecret } from "../lib/telegram.js";

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(request) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return new Response("not set up", { status: 503 });
  if (!same(request.headers.get("x-telegram-bot-api-secret-token") ?? "", webhookSecret())) return new Response("no", { status: 401 });
  let next = route(await request.json(), process.env.ALLOWED_TELEGRAM_ID);
  if (next.raw || next.doc) {
    try {
      next = await intake(next);
    } catch (e) {
      console.error("intake failed", e);
      // A plain link can still be handled without storage. A piece of a transcript can't.
      if (next.action !== "job" && next.raw?.length >= 300) next = { ...next, action: "reply", credits: false, text: "I couldn't keep that text just now. Wait a minute and send it again." };
    }
  }
  // Answer Telegram at once, or it sends the same link again while we work.
  if (next.action !== "ignore") waitUntil(handle(next).catch((e) => console.error("handler failed", e)));
  return new Response("ok");
}

async function handle(next) {
  if (next.action === "reply") return sendText(next.chatId, next.text + (next.credits ? await creditsLine() : ""));
  if (next.action === "status") return sendStatus(next);
  if (next.action === "file") return takeFile(next);
  if (next.action === "button") return pressButton(next);
  await sendText(next.chatId, next.ack);
  await runJob(next);
}
