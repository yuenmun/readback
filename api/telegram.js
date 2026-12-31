import { timingSafeEqual } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { runJob } from "../lib/job.js";
import { route } from "../lib/route.js";
import { creditsLine } from "../lib/supadata.js";
import { sendText, webhookSecret } from "../lib/telegram.js";

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(request) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return new Response("not set up", { status: 503 });
  if (!same(request.headers.get("x-telegram-bot-api-secret-token") ?? "", webhookSecret())) return new Response("no", { status: 401 });
  const next = route(await request.json(), process.env.ALLOWED_TELEGRAM_ID);
  // Answer Telegram at once, or it sends the same link again while we work.
  if (next.action !== "ignore") waitUntil(handle(next).catch((e) => console.error("handler failed", e)));
  return new Response("ok");
}

async function handle(next) {
  if (next.action === "reply") return sendText(next.chatId, next.text + (next.credits ? await creditsLine() : ""));
  await sendText(next.chatId, next.ack);
  await runJob(next);
}
