import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, test } from "node:test";
import { isOwner } from "../lib/auth.js";
import { cleanTags, deleteVideo, getIndex, getVideo, saveVideo, search, setBookmark, setTags } from "../lib/library.js";
import { memoryBackend, strongEtag, useBackend } from "../lib/storage.js";

let store;
beforeEach(() => useBackend((store = memoryBackend())));
const md = (t) => `# T\n\nSource: x\n\n---\n\n## Executive Summary\n\n* a\n\n---\n\n## First\n\n${t}\n`;
const add = (id, title, text) => saveVideo({ id, title, videoTitle: "Orig", takeaways: ["a"], markdown: md(text) });

test("saves, reads back and searches in three languages", async () => {
  await add("aaaaaaaaaaa", "Monkeys", "The **Panic Monster** wakes up. ＡＩ tools.");
  await add("bbbbbbbbbbb", "拖延", "恐慌怪獸會醒來");
  await add("ccccccccccc", "先延ばし", "パニックモンスターが目を覚ます");
  assert.deepEqual((await getIndex()).videos.map((v) => v.id), ["ccccccccccc", "bbbbbbbbbbb", "aaaaaaaaaaa"]);
  const v = await getVideo("aaaaaaaaaaa");
  assert.deepEqual(v.cards.map((c) => c.heading), ["First"]);
  assert.deepEqual((await search("panic MONSTER")).map((h) => h.id), ["aaaaaaaaaaa"]);
  assert.match((await search("panic monster"))[0].snippet, /Panic Monster/);
  assert.equal((await search("ai tools")).length, 1);
  assert.equal((await search("怪獸"))[0].id, "bbbbbbbbbbb");
  assert.equal((await search("モンスター"))[0].id, "ccccccccccc");
  assert.equal((await search("nothing here")).length, 0);
  await setTags("bbbbbbbbbbb", ["work"]);
  assert.equal((await search("work"))[0].id, "bbbbbbbbbbb");
});

test("remaking a video keeps its tags and bookmark", async () => {
  await add("aaaaaaaaaaa", "One", "x");
  await setTags("aaaaaaaaaaa", ["#AI", "ai", " two  words ", "", 5]);
  await setBookmark("aaaaaaaaaaa", true);
  await add("aaaaaaaaaaa", "Two", "y");
  const [v, ...rest] = (await getIndex()).videos;
  assert.equal(rest.length, 0);
  assert.deepEqual([v.title, v.tags, v.bookmarked], ["Two", ["AI", "two words", "5"], true]);
  assert.deepEqual(cleanTags("junk"), []);
});

test("version labels of larger files are accepted when saving", () => {
  assert.equal(strongEtag('W/"abc"'), '"abc"');
  assert.equal(strongEtag('"abc"'), '"abc"');
  assert.equal(strongEtag(undefined), undefined);
});

test("delete removes the text everywhere", async () => {
  await add("aaaaaaaaaaa", "One", "secretword");
  await add("bbbbbbbbbbb", "Two", "other");
  assert.equal(await deleteVideo("aaaaaaaaaaa"), true);
  assert.equal(await getVideo("aaaaaaaaaaa"), null);
  assert.equal((await search("secretword")).length, 0);
  assert.equal(store.files.has("texts/aaaaaaaaaaa.gz"), false);
  assert.equal(await deleteVideo("aaaaaaaaaaa"), false);
  assert.equal(await setBookmark("aaaaaaaaaaa", true), null);
});

test("changes made at the same moment are all kept", async () => {
  await Promise.all(["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"].map((id) => add(id, id, id)));
  await Promise.all([setBookmark("aaaaaaaaaaa", true), setTags("bbbbbbbbbbb", ["t"]), setBookmark("ccccccccccc", true)]);
  const ix = Object.fromEntries((await getIndex()).videos.map((v) => [v.id, v]));
  assert.ok(ix.aaaaaaaaaaa.bookmarked && ix.ccccccccccc.bookmarked && ix.bbbbbbbbbbb.tags[0] === "t");
  assert.equal((await search("ccccccccccc")).length, 1);
});

test("a search reads two files however many videos there are", async () => {
  for (let i = 0; i < 30; i++) await add(`vid${String(i).padStart(8, "0")}`, `V${i}`, "same words");
  store.stats.reads = 0;
  assert.equal((await search("same words")).length, 30);
  assert.equal(store.stats.reads, 2);
});

test("only the owner's signed Telegram session gets in", () => {
  const sign = (over = {}, token = "tok") => {
    const f = { auth_date: String(Math.floor(Date.now() / 1000)), signature: "zz", user: JSON.stringify({ id: 7, first_name: "Vé & co" }), ...over };
    const check = Object.entries(f).map(([k, v]) => `${k}=${v}`).sort().join("\n");
    const key = createHmac("sha256", "WebAppData").update(token).digest();
    return new URLSearchParams({ ...f, hash: createHmac("sha256", key).update(check).digest("hex") }).toString();
  };
  const o = { token: "tok", ownerId: "7" };
  assert.equal(isOwner(sign(), o), true);
  assert.equal(isOwner(sign({ user: JSON.stringify({ id: 8 }) }), o), false);
  assert.equal(isOwner(sign({}, "other"), o), false);
  assert.equal(isOwner(sign().replace("signature=zz", "signature=yy"), o), false);
  assert.equal(isOwner(sign({ auth_date: "1000" }), o), false);
  for (const bad of ["", "hash=", "hash=zz&user=1", undefined]) assert.equal(isOwner(bad, o), false);
  assert.equal(isOwner(sign(), { token: "tok", ownerId: undefined }), false);
});
