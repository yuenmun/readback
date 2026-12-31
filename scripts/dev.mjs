// Shows the library on this Mac with made-up storage and a stand-in for Telegram. Touches nothing real.
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { memoryBackend, useBackend } from "../lib/storage.js";

Object.assign(process.env, { TELEGRAM_BOT_TOKEN: "dev-token", ALLOWED_TELEGRAM_ID: "7", VERCEL_PROJECT_PRODUCTION_URL: "localhost" });
useBackend(memoryBackend());
const { saveVideo, setTags } = await import("../lib/library.js");
const { GET, POST } = await import("../api/library.js");

const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: "q", signature: "s", user: JSON.stringify({ id: 7, first_name: "V" }) };
const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join("\n");
const h = (k, t) => createHmac("sha256", k).update(t);
const initData = new URLSearchParams({ ...fields, hash: h(h("WebAppData", "dev-token").digest(), check).digest("hex") }).toString();

for (const file of process.argv.slice(2)) {
  const markdown = readFileSync(file, "utf8");
  const takeaways = markdown.split("\n---\n")[1].split("\n").filter((l) => l.startsWith("* ")).map((l) => l.slice(2));
  const id = file.split("/").pop().replace(/\W/g, "").padEnd(11, "0").slice(-11);
  await saveVideo({ id, title: markdown.split("\n")[0].slice(2), videoTitle: markdown.match(/Source: (.*) - http/)?.[1], takeaways, markdown });
}
const { readFile } = await import("node:fs/promises");
const real = globalThis.fetch;
globalThis.fetch = (u, i) => (String(u).includes("api.telegram.org") ? Promise.resolve(Response.json({ ok: true, result: {} })) : real(u, i));

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/library") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const r = await (req.method === "POST" ? POST : GET)(new Request(url, { method: req.method, headers: req.headers, body: req.method === "POST" ? Buffer.concat(chunks) : undefined }));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(await r.text());
  }
  if (url.pathname === "/") return res.writeHead(302, { location: "/library" }).end();
  if (url.pathname === "/stub.js") {
    const signed = url.searchParams.has("out") ? "" : initData;
    res.writeHead(200, { "content-type": "text/javascript" });
    return res.end(`window.Telegram={WebApp:{initData:${JSON.stringify(signed)},ready(){},expand(){},close(){document.title="closed"},openLink(u){document.title="opened "+u},BackButton:{show(){},hide(){},onClick(){}}}}`);
  }
  const path = new URL(`../public${url.pathname === "/library" ? "/library.html" : url.pathname}`, import.meta.url);
  if (!existsSync(path)) return res.writeHead(404).end();
  let body = await readFile(path, "utf8");
  if (url.pathname === "/library") body = body.replace("https://telegram.org/js/telegram-web-app.js", `/stub.js${url.searchParams.has("out") ? "?out" : ""}`);
  const type = { html: "text/html", css: "text/css", js: "text/javascript" }[path.pathname.split(".").pop()];
  const csp = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url))).headers[0].headers[0].value;
  res.writeHead(200, { "content-type": `${type}; charset=utf-8`, ...(type === "text/html" && { "content-security-policy": csp }) });
  res.end(body);
}).listen(Number(process.env.PORT ?? 4173), () => console.log("ready"));
