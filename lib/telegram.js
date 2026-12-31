import { createHmac } from "node:crypto";

export const webhookSecret = () =>
  createHmac("sha256", process.env.TELEGRAM_BOT_TOKEN).update("webhook").digest("hex");

export const libraryUrl = (id) => `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/library${id ? `?v=${id}` : ""}`;

export async function telegram(method, payload, canRetry = true) {
  const isForm = payload instanceof FormData;
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: isForm ? undefined : { "content-type": "application/json" },
    body: isForm ? payload : JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => ({}));
  // Telegram asks us to slow down when many messages go out in a row.
  const wait = body.parameters?.retry_after;
  if (canRetry && wait <= 20) {
    await new Promise((r) => setTimeout(r, wait * 1000));
    return telegram(method, payload, false);
  }
  if (!body.ok) throw new Error(`Telegram ${method} failed: ${body.description || res.status}`);
  return body.result;
}

export async function downloadFile(file_id) {
  const { file_path } = await telegram("getFile", { file_id });
  const res = await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${file_path}`, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Telegram file download failed: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export const sendText = (chat_id, text, buttons) =>
  telegram("sendMessage", {
    chat_id,
    text: text.length > 4000 ? `${text.slice(0, 3999)}…` : text,
    link_preview_options: { is_disabled: true },
    ...(buttons && { reply_markup: { inline_keyboard: [buttons] } }),
  });

// Sends the finished text in order, spaced to stay under Telegram's one-a-second limit.
export async function sendAll(chat_id, messages, gapMs = Number(process.env.MESSAGE_GAP_MS ?? 1100)) {
  for (const [i, text] of messages.entries()) {
    if (i) await new Promise((r) => setTimeout(r, gapMs));
    await telegram("sendMessage", { chat_id, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  }
}

export function sendFile(chatId, name, content, caption) {
  const form = new FormData();
  form.set("chat_id", String(chatId));
  form.set("caption", caption);
  form.set("document", new Blob([content], { type: "text/markdown" }), name);
  return telegram("sendDocument", form);
}
