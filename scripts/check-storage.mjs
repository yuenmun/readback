// Checks the real Vercel storage with one throwaway file, then removes it.
import { randomBytes } from "node:crypto";
import { readJson, removeFile, updateJson } from "../lib/storage.js";
const p = `selftest/${Date.now()}.gz`;
// Real files are 10 KB and up, and Vercel treats those differently from tiny ones.
const filler = randomBytes(30_000).toString("base64");
try {
  console.log("missing file reads as empty:", (await readJson(p, "none")).value === "none");
  await updateJson(p, { n: 0, seen: [], filler }, (v) => void v.n++);
  console.log("create, then read:", (await readJson(p)).value.n === 1);
  await updateJson(p, {}, (v) => void v.n++);
  console.log("change shows at once:", (await readJson(p)).value.n === 2);
  await Promise.all([1, 2, 3].map((i) => updateJson(p, {}, (v) => void v.seen.push(i))));
  console.log("three changes at once all kept:", (await readJson(p)).value.seen.sort().join() === "1,2,3");
  const q = p.replace(".gz", "b.gz");
  await Promise.all([1, 2].map((i) => updateJson(q, { seen: [], filler }, (v) => void v.seen.push(i))));
  console.log("two creations at once both kept:", (await readJson(q)).value.seen.sort().join() === "1,2");
  await removeFile(q);
} finally {
  await removeFile(p);
  console.log("removed:", (await readJson(p, null)).value === null);
}
