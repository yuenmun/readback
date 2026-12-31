import assert from "node:assert/strict";
import { test } from "node:test";
import { toBlocks } from "../lib/blocks.js";
import { toMessages } from "../lib/messages.js";
import { refine } from "../lib/refine.js";
import { route } from "../lib/route.js";
import { cleanTranscript, countWords, splitTranscript } from "../lib/text.js";
import { findVideoIds } from "../lib/youtube.js";

test("finds the video in every kind of link", () => {
  const id = "dQw4w9WgXcQ";
  for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=abc`, `m.youtube.com/watch?app=desktop&v=${id}&t=3s`, `https://youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}?x=1`, `看这个 https://youtu.be/${id}。`])
    assert.deepEqual(findVideoIds(u), [id], u);
  for (const u of ["hello", "https://vimeo.com/123", "https://youtube.com/@channel", "https://youtu.be/short"]) assert.deepEqual(findVideoIds(u), [], u);
});

test("splitting loses nothing, in English, unpunctuated English, Chinese and Japanese", () => {
  for (const s of ["This is a sentence about work. ", "words with no punctuation at all ", "今天我们来聊一聊人工智能的发展。", "今日は人工知能について話します。", "没有标点的中文内容一直说下去"]) {
    const text = s.repeat(1500);
    const parts = splitTranscript(text);
    assert.ok(parts.length > 1);
    assert.equal(parts.join(""), text);
    for (const p of parts) assert.ok(countWords(p) < 2900, `${countWords(p)}`);
  }
  assert.equal(splitTranscript("short").length, 1);
});

test("removes caption timestamps but keeps spoken times", () => {
  assert.equal(cleanTranscript("0:01:23.450 --> 0:01:27.890 meet at 10:30 today"), "meet at 10:30 today");
});

const msg = (text, id = 7, type = "private") => ({ message: { text, from: { id }, chat: { id, type } } });
test("only the owner can use it", () => {
  const link = "https://youtu.be/dQw4w9WgXcQ";
  assert.equal(route(msg(link), "7").action, "job");
  assert.equal(route(msg(link, 8), "7").action, "ignore");
  assert.equal(route(msg(link, 7, "group"), "7").action, "ignore");
  assert.match(route(msg(link), undefined).text, /ID is 7/);
  assert.equal(route(msg("hi"), "7").action, "reply");
  assert.match(route(msg(`${link} https://youtu.be/aaaaaaaaaaa`), "7").text, /one at a time/);
  assert.equal(route({ edited_message: {} }, "7").action, "ignore");
});

test("retries a part that is too short, keeps order, and builds the card format", async () => {
  const transcript = "The speaker explains one idea here. ".repeat(900);
  const seen = {};
  const ask = async ({ user, schema }) => {
    if (schema) return { text: JSON.stringify({ title: "T", takeaways: ["a", "b", "c"], books: [], websites: ["x.com"], tools: [] }) };
    const n = user.match(/part (\d)/)[1];
    seen[n] = (seen[n] ?? 0) + 1;
    if (n === "2" && seen[n] === 1) return { text: "## Too short" };
    return { text: `---\n## Part ${n}\n\n${"word ".repeat(2600)}\n---` };
  };
  const r = await refine({ transcript, videoTitle: "V", url: "U", ask });
  assert.equal(seen["2"], 2);
  assert.equal(seen["1"], 1);
  assert.ok(r.markdown.indexOf("Part 1") < r.markdown.indexOf("Part 2"));
  assert.ok(r.markdown.startsWith("# T\n\nSource: V - U\n\n---\n\n## Executive Summary"));
  assert.ok(!/---\s*---/.test(r.markdown));
  assert.match(r.markdown, /## Mentioned Resources\n\n\* \*\*Websites:\*\* x\.com\n$/);
});

test("turns markdown into document blocks", () => {
  assert.deepEqual(toBlocks("## H\n\n---\n* a **b** c\n  * d\n1. e"), [
    { type: "heading", level: 2, runs: [{ t: "H" }] },
    { type: "rule" },
    { type: "bullet", level: 0, runs: [{ t: "a " }, { t: "b", b: true }, { t: " c" }] },
    { type: "bullet", level: 1, runs: [{ t: "d" }] },
    { type: "number", n: 1, level: 0, runs: [{ t: "e" }] },
  ]);
});

test("messages fit Telegram, keep every word and escape symbols", () => {
  const md = `# T & <b>\n\nSource: x\n\n---\n\n## H\n\n* a **b** c\n\n---\n\n${"很长的句子。".repeat(1500)}\n\n---\n\n${"line of words\n".repeat(900)}`;
  const out = toMessages(md);
  assert.ok(out.every((m) => m.length < 4096));
  assert.ok(out[0].startsWith("<b>T &amp; &lt;b&gt;</b>"));
  assert.ok(out[0].includes("• a <b>b</b> c"));
  assert.equal(out.join("").replace(/\n/g, "").match(/很长的句子/g).length, 1500);
  assert.equal(out.join("\n").match(/line of words/g).length, 900);
});

test("bold and italics become Telegram formatting, sums are left alone", () => {
  const [m] = toMessages("**a *b* c** and *d* but 2 * 3 * 4");
  assert.equal(m, "<b>a <i>b</i> c</b> and <i>d</i> but 2 * 3 * 4");
});
