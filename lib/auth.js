import { createHmac, timingSafeEqual } from "node:crypto";

const WEEK = 7 * 24 * 3600;
const hmac = (key, text) => createHmac("sha256", key).update(text).digest();

// Telegram signs a note saying who opened the page. This checks the signature and that it is the owner.
export function isOwner(initData, { token = process.env.TELEGRAM_BOT_TOKEN, ownerId = process.env.ALLOWED_TELEGRAM_ID, now = Date.now() } = {}) {
  if (!initData || !token || !ownerId) return false;
  const fields = new URLSearchParams(initData);
  const hash = Buffer.from(fields.get("hash") ?? "", "hex");
  fields.delete("hash");
  const check = [...fields].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const expected = hmac(hmac("WebAppData", token), check);
  if (hash.length !== expected.length || !timingSafeEqual(hash, expected)) return false;
  if (now / 1000 - Number(fields.get("auth_date")) > WEEK) return false;
  try {
    return String(JSON.parse(fields.get("user")).id) === String(ownerId).trim();
  } catch {
    return false;
  }
}
