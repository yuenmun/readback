import { toBlocks } from "./blocks.js";

// Asks the Google script to make a Doc. Off unless GOOGLE_SCRIPT_URL is set.
export async function createDoc(title, markdown) {
  const res = await fetch(process.env.GOOGLE_SCRIPT_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title, blocks: toBlocks(markdown) }),
    signal: AbortSignal.timeout(60000),
  });
  const body = JSON.parse(await res.text()); // Google returns a web page, not JSON, when the script fails
  if (!body.url) throw new Error(body.error || "no document link returned");
  return body.url;
}
