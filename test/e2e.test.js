// The whole journey with every outside service faked: link in, file + Doc + takeaways out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

Object.assign(process.env, { TELEGRAM_BOT_TOKEN: "test-token", SUPADATA_API_KEY: "test", ANTHROPIC_API_KEY: "test", ALLOWED_TELEGRAM_ID: "7", GOOGLE_SCRIPT_URL: "https://script.test/exec", VERCEL_PROJECT_PRODUCTION_URL: "bot.test", MESSAGE_GAP_MS: "0" });

const calls = [];
let supadata, google, claudeStatus;
const goodBalance = () => json({ organizationId: "o", plan: "Free", maxCredits: 100, usedCredits: 13 });
let balance = goodBalance;
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const sse = (text) => {
  const ev = [
    ["message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 20 } }],
    ["message_stop", { type: "message_stop" }],
  ];
  return new Response(ev.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
};
globalThis.fetch = async (input, init = {}) => {
  const url = String(input.url ?? input);
  if (url.includes("api.telegram.org")) {
    const method = url.split("/").pop();
    const body = init.body instanceof FormData ? { file: await init.body.get("document").text(), name: init.body.get("document").name } : JSON.parse(init.body);
    calls.push({ method, ...body });
    return json({ ok: true, result: { username: "mybot", type: "web_app" } });
  }
  if (url.includes("oembed")) return json({ title: "My video" });
  if (url.endsWith("supadata.ai/v1/me")) return balance();
  if (url.includes("supadata")) return supadata(url);
  if (url.includes("script.test")) return google(JSON.parse(init.body));
  if (url.includes("anthropic")) {
    if (claudeStatus) return json({ type: "error", error: claudeStatus.error }, claudeStatus.status);
    const req = JSON.parse(init.body);
    calls.push({ claude: req });
    return sse(req.output_config.format ? JSON.stringify({ title: "Good title", takeaways: ["one", "two", "three"], books: [], websites: [], tools: [] }) : `## Topic\n\n${"useful words here ".repeat(20)}`);
  }
  throw new Error(`unexpected request ${url}`);
};

// Run the Google script against a stand-in for Google Docs.
const made = [];
const doc = (() => {
  const add = (kind) => (text) => {
    const it = { kind, text, bold: [], setHeading: (h) => (it.heading = h), setListId: (o) => (it.sameList = o), setNestingLevel: (n) => (it.level = n), setGlyphType: (g) => (it.glyph = g), editAsText: () => ({ setBold: (a, b, v) => { assert.ok(b < text.length); if (v) it.bold.push(text.slice(a, b + 1)); } }) };
    made.push(it);
    return it;
  };
  const body = { appendHorizontalRule: () => made.push({ kind: "rule" }), appendListItem: add("item"), appendParagraph: add("para"), getNumChildren: () => 9, getChild: () => 0, removeChild() {} };
  return { getBody: () => body, saveAndClose() {}, getUrl: () => "https://docs.google.com/document/d/abc" };
})();
const gs = vm.createContext({ DocumentApp: { create: () => doc, GlyphType: { BULLET: "b", NUMBER: "n" }, ParagraphHeading: { NORMAL: "p", HEADING1: "h1", HEADING2: "h2", HEADING3: "h3" } }, ContentService: { MimeType: {}, createTextOutput: (t) => ({ setMimeType: () => t }) } });
vm.runInContext(readFileSync(new URL("../google-apps-script/Code.gs", import.meta.url), "utf8"), gs);
const goodGoogle = (body) => new Response(gs.doPost({ postData: { contents: JSON.stringify(body) } }));

// Collect the background work so the test can wait for it, as Vercel does.
const pending = [];
globalThis[Symbol.for("@vercel/request-context")] = { get: () => ({ waitUntil: (p) => pending.push(p) }) };
const { POST } = await import("../api/telegram.js");
const { GET } = await import("../api/setup.js");
const { memoryBackend, useBackend } = await import("../lib/storage.js");
const { getVideo, markOpened } = await import("../lib/library.js");
const { webhookSecret } = await import("../lib/telegram.js");

async function send(update, secret = webhookSecret()) {
  calls.length = 0;
  const res = await POST(new Request("https://bot.test/api/telegram", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(update) }));
  await Promise.all(pending.splice(0));
  return res;
}
const from = { id: 7 };
const link = { message: { text: "https://youtu.be/dQw4w9WgXcQ", from, chat: { id: 7, type: "private" } } };
const texts = () => calls.filter((c) => c.method === "sendMessage").map((c) => c.text).join("\n");
const reset = () => { supadata = () => json({ content: "some spoken words here ".repeat(15), lang: "en" }); google = goodGoogle; claudeStatus = null; useBackend(memoryBackend()); };

test("a link gives a short message, a reading button and a saved copy", async () => {
  reset();
  delete process.env.GOOGLE_SCRIPT_URL;
  google = () => assert.fail("Google was contacted");
  assert.equal((await send(link)).status, 200);
  const card = calls.find((c) => c.reply_markup);
  assert.equal(card.reply_markup.inline_keyboard[0][0].web_app.url, "https://bot.test/library?v=dQw4w9WgXcQ");
  assert.match(card.text, /^Good title\n1 min read\n\n• one/);
  assert.doesNotMatch(texts(), /useful words here/);
  const { claude } = calls.find((c) => c.claude);
  assert.equal(claude.model, "claude-opus-5-6");
  assert.equal(claude.fallbacks, undefined);
  assert.equal(claude.system, readFileSync(new URL("../prompt.md", import.meta.url), "utf8"));
  assert.match((await getVideo("dQw4w9WgXcQ")).markdown, /Source: My video - https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ/);
  assert.ok(calls.some((c) => c.method === "sendDocument"), "file comes along until the library has been opened");
});

test("after the library has been opened, the file no longer comes", async () => {
  reset();
  await markOpened();
  await send(link);
  assert.ok(calls.some((c) => c.reply_markup) && !calls.some((c) => c.method === "sendDocument"));
});

test("shows how many videos are left, and copes when Supadata can't say", async () => {
  const hello = { message: { text: "hi", from, chat: { id: 7, type: "private" } } };
  reset();
  await send(link);
  assert.match(calls.find((c) => c.reply_markup).text, /\n\n87 of 100 videos left on Supadata this month\.$/);
  await send(hello);
  assert.match(texts(), /^Paste a YouTube link[^]*87 of 100 videos left/);
  for (const bad of [() => json({}, 500), () => json({ plan: "Free" }), () => { throw new Error("offline"); }]) {
    reset();
    balance = bad;
    await send(link);
    assert.ok(calls.find((c) => c.reply_markup), "the video still arrives");
    await send(hello);
    assert.match(texts(), /^Paste a YouTube link/);
    assert.doesNotMatch(texts(), /left on Supadata|undefined|NaN/);
  }
  balance = () => json({ maxCredits: 3000, usedCredits: 3001 });
  await send(hello);
  assert.match(texts(), /\n0 of 3,000 videos left/);
  balance = goodBalance;
});

test("a repeat link reopens the saved copy without spending credit", async () => {
  reset();
  await send(link);
  supadata = () => assert.fail("Supadata was contacted");
  await send(link);
  assert.ok(!calls.some((c) => c.claude));
  assert.match(calls.at(-1).text, /already in your library/);
});

test("if saving fails, the whole text still arrives in the chat", async () => {
  reset();
  useBackend({ read: async () => null, write: async () => { throw new Error("storage down"); }, remove: async () => {} });
  await send(link);
  assert.match(texts(), /couldn't save/);
  assert.match(texts(), /useful words here/);
  assert.equal(calls.at(-1).method, "sendDocument");
});

test("Google Docs can still be switched on", async () => {
  reset();
  process.env.GOOGLE_SCRIPT_URL = "https://script.test/exec";
  await send(link);
  assert.equal(calls.at(-1).reply_markup.inline_keyboard[0][0].url, "https://docs.google.com/document/d/abc");
  assert.ok(made.some((m) => m.heading === "h1" && m.text === "Good title"));
  assert.ok(made.some((m) => m.bold?.includes("Key Takeaways")));
  reset();
  google = () => new Response("<html>Sign in</html>");
  await send(link);
  assert.match(calls.at(-1).text, /Google Doc couldn't be created/);
  delete process.env.GOOGLE_SCRIPT_URL;
});

test("strangers and forged requests get nothing", async () => {
  reset();
  assert.equal((await send(link, "wrong")).status, 401);
  assert.equal(calls.length, 0);
  await send({ message: { ...link.message, from: { id: 8 } } });
  assert.equal(calls.length, 0);
});

test("no captions means a plain refusal, with no audio transcription and no Claude cost", async () => {
  for (const reply of [() => json({}, 206), () => json({ content: "" })]) {
    reset();
    const asked = [];
    supadata = (u) => (asked.push(u), reply());
    await send(link);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /mode=native/);
    assert.match(calls.at(-1).text, /has no transcript, so I can't process it/);
    assert.equal(calls.at(-1).reply_markup, undefined);
    assert.ok(!calls.some((c) => c.claude || c.method === "sendDocument"));
  }
});

test("problems are explained in plain words", async () => {
  for (const [status, words] of [[401, /rejected its key/], [402, /credits have run out/], [404, /can't be opened/], [429, /limit was reached/], [500, /couldn't fetch/]]) {
    reset();
    supadata = () => json({ message: "x" }, status);
    await send(link);
    assert.match(texts(), words, String(status));
  }
  reset();
  claudeStatus = { status: 400, error: { type: "invalid_request_error", message: "Your credit balance is too low" } };
  await send(link);
  assert.match(texts(), /credit has run out/);
});

test("the setup page connects Telegram", async () => {
  calls.length = 0;
  assert.match(await (await GET()).text(), /@mybot/);
  assert.equal(calls[0].url, "https://bot.test/api/telegram");
  assert.equal(calls[0].secret_token, webhookSecret());
  const menu = calls.find((c) => c.method === "setChatMenuButton");
  assert.equal(menu.chat_id, 7);
  assert.equal(menu.menu_button.web_app.url, "https://bot.test/library");
});
