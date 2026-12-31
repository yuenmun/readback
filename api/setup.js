import { libraryUrl, telegram, webhookSecret } from "../lib/telegram.js";

// Open this page once after deploying. It connects the Telegram bot to this program.
export async function GET() {
  const page = (text, status = 200) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
  const missing = ["TELEGRAM_BOT_TOKEN", "SUPADATA_API_KEY", "ANTHROPIC_API_KEY"].filter((k) => !process.env[k]);
  if (missing.length) return page(`Not ready. Add these in Vercel, then redeploy: ${missing.join(", ")}`, 503);
  try {
    await telegram("setWebhook", {
      url: `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/api/telegram`,
      secret_token: webhookSecret(),
      allowed_updates: ["message", "callback_query"],
      max_connections: 1, // one at a time, so the pieces of a long pasted transcript arrive in order
    });
    if (process.env.ALLOWED_TELEGRAM_ID) {
      // Only the owner's chat gets the Library button.
      const chat_id = Number(process.env.ALLOWED_TELEGRAM_ID);
      await telegram("setChatMenuButton", { chat_id, menu_button: { type: "web_app", text: "Library", web_app: { url: libraryUrl() } } });
      const button = await telegram("getChatMenuButton", { chat_id });
      if (button.type !== "web_app") return page("The bot is connected, but Telegram didn't accept the Library button.", 502);
    }
    const me = await telegram("getMe", {});
    return page(`Connected. Open Telegram and send a message to @${me.username}.`);
  } catch (e) {
    console.error(e);
    return page("Telegram refused the connection. Check that TELEGRAM_BOT_TOKEN was copied in full, then redeploy.", 502);
  }
}
