// The saved videos.
//   index.gz            the list: titles, dates, tags, bookmarks
//   texts/<id>.gz       one finished text per video
//   search/<month>.gz   that month's texts together, so a search is a few reads rather than one per video
import { toCards } from "./blocks.js";
import { readJson, removeFile, updateJson } from "./storage.js";
import { countWords } from "./text.js";

const INDEX = "index.gz";
const EMPTY = { opened: false, videos: [] };
const textPath = (id) => `texts/${id}.gz`;
const searchPath = (month) => `search/${month}.gz`;

export const normalise = (s) => s.normalize("NFKC").toLowerCase();
export const minutesToRead = (markdown) => Math.max(1, Math.round(countWords(markdown) / 230));

export async function getIndex() {
  return (await readJson(INDEX, structuredClone(EMPTY))).value;
}

export async function saveVideo({ id, title, videoTitle, takeaways, markdown }) {
  const index = await getIndex();
  const old = index.videos.find((v) => v.id === id);
  const savedAt = old?.savedAt ?? new Date().toISOString();
  const month = savedAt.slice(0, 7);
  await updateJson(textPath(id), {}, (t) => void Object.assign(t, { markdown }));
  await updateJson(searchPath(month), {}, (all) => void (all[id] = markdown.replace(/[*#]+|^---$/gm, " ").replace(/\s+/g, " ")));
  const entry = { id, title, videoTitle, takeaways, minutes: minutesToRead(markdown), savedAt };
  // The list is written last, so a video only appears once everything it needs is saved.
  await updateJson(INDEX, EMPTY, (ix) => {
    const at = ix.videos.findIndex((v) => v.id === id);
    if (at >= 0) Object.assign(ix.videos[at], entry);
    else ix.videos.unshift({ ...entry, tags: [], bookmarked: false });
  });
  return entry;
}

export async function getVideo(id) {
  const [index, text] = await Promise.all([getIndex(), readJson(textPath(id), null)]);
  const meta = index.videos.find((v) => v.id === id);
  if (!meta || !text.value) return null;
  // The title and takeaways cards are shown separately at the top of the page.
  return { ...meta, markdown: text.value.markdown, cards: toCards(text.value.markdown).slice(2) };
}

export async function deleteVideo(id) {
  const removed = await updateJson(INDEX, EMPTY, (ix) => {
    const at = ix.videos.findIndex((v) => v.id === id);
    return at < 0 ? null : ix.videos.splice(at, 1)[0];
  });
  if (!removed) return false;
  await updateJson(searchPath(removed.savedAt.slice(0, 7)), {}, (all) => void delete all[id]);
  await removeFile(textPath(id));
  return true;
}

const edit = (id, change) =>
  updateJson(INDEX, EMPTY, (ix) => {
    const v = ix.videos.find((x) => x.id === id);
    if (!v) return null;
    change(v);
    return v;
  });

export const setBookmark = (id, on) => edit(id, (v) => (v.bookmarked = !!on));

export function cleanTags(tags) {
  const seen = new Map();
  for (const t of Array.isArray(tags) ? tags : []) {
    const tag = String(t).replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (tag && !seen.has(normalise(tag))) seen.set(normalise(tag), tag);
  }
  return [...seen.values()].slice(0, 20);
}
export const setTags = (id, tags) => edit(id, (v) => (v.tags = cleanTags(tags)));

export async function markOpened() {
  await updateJson(INDEX, EMPTY, (ix) => void (ix.opened = true));
}

export async function search(query) {
  const words = normalise(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const index = await getIndex();
  const months = [...new Set(index.videos.map((v) => v.savedAt.slice(0, 7)))];
  const texts = Object.assign({}, ...(await Promise.all(months.map(async (m) => (await readJson(searchPath(m), {})).value))));
  const hits = [];
  for (const v of index.videos) {
    const text = (texts[v.id] ?? "").normalize("NFKC");
    const lower = text.toLowerCase();
    const all = `${normalise([v.title, v.videoTitle ?? "", ...v.tags].join(" "))} ${lower}`;
    if (!words.every((w) => all.includes(w))) continue;
    const at = lower.indexOf(words[0]);
    let snippet = "";
    if (at >= 0) {
      const from = Math.max(0, at - 40);
      snippet = `${from ? "…" : ""}${text.slice(from, at + 90).trim()}…`;
    }
    hits.push({ id: v.id, snippet });
  }
  return hits;
}
