import { findVideoIds } from "./youtube.js";

// Decides what to do with one Telegram update. No network calls, so it is easy to test.
export function route(update, allowedId) {
  const tap = update.callback_query;
  if (tap) {
    if (!allowedId || String(tap.from.id) !== String(allowedId).trim() || tap.message?.chat.type !== "private") return { action: "ignore" };
    return { action: "button", chatId: tap.message.chat.id, messageId: tap.message.message_id, queryId: tap.id, data: tap.data ?? "" };
  }
  const msg = update.message;
  const from = msg?.from;
  if (!msg || !from || msg.chat.type !== "private") return { action: "ignore" };
  const chatId = msg.chat.id;
  if (!allowedId) return { action: "reply", chatId, text: `Your Telegram ID is ${from.id}\n\nAdd it in Vercel as ALLOWED_TELEGRAM_ID, then redeploy. The bot does nothing until that is set.` };
  if (String(from.id) !== String(allowedId).trim()) return { action: "ignore" };

  const text = [msg.text, msg.caption, ...(msg.entities ?? []).map((e) => e.url)].filter(Boolean).join(" ");
  const ids = findVideoIds(text);
  const kept = { chatId, messageId: msg.message_id, raw: msg.text, doc: msg.document, videoIds: ids };
  if (!ids.length) return { ...kept, action: "reply", credits: true, text: "Paste a YouTube link and I'll turn the video into cards and save it. Tap Library, next to the message box, to see everything you've saved." };
  if (ids.length > 1) return { ...kept, action: "reply", text: `I found ${ids.length} links. Send them one at a time, each in its own message.` };
  return { ...kept, action: "job", videoId: ids[0], ack: "Got it. Fetching the transcript." };
}
