const tg = window.Telegram?.WebApp;
const app = document.getElementById("app");
const toastBox = document.getElementById("toast");
const state = { videos: [], query: "", hits: null, marked: false, tag: null, scroll: 0 };

// Builds page elements. Text always goes in as plain text, so nothing in a transcript or tag can run as code.
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k === "onclick" || k === "oninput" || k === "onsubmit") node[k] = v;
    else if (k === "class") node.className = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return node;
}

function icon(d, size = 22) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}
const BOOKMARK = "M6 4h12v16l-6-4.5L6 20z";
const BACK = "M15 5l-7 7 7 7";

// Reading text size, remembered on this device. "letter" is how big the A is drawn on its button.
const SIZES = [
  { id: "small", label: "Small", scale: 0.89, letter: 20 },
  { id: "standard", label: "Standard", scale: 1, letter: 24 },
  { id: "large", label: "Large", scale: 1.17, letter: 29 },
  { id: "xlarge", label: "Extra large", scale: 1.34, letter: 35 },
];
let size = "standard";
function setSize(id) {
  const next = SIZES.find((s) => s.id === id);
  if (!next) return;
  size = id;
  document.documentElement.style.setProperty("--fs", next.scale);
}
try {
  setSize(localStorage.getItem("text-size"));
} catch {}

let toastTimer;
function toast(text) {
  toastBox.textContent = text;
  toastBox.className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastBox.className = ""), 2600);
}

class SignIn extends Error {}
class Missing extends Error {}
async function api(query, body) {
  const res = await fetch(`/api/library${query}`, {
    method: body ? "POST" : "GET",
    headers: { "x-telegram-init-data": tg?.initData ?? "", ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401) throw new SignIn();
  if (res.status === 404) throw new Missing();
  if (!res.ok) throw new Error(`error ${res.status}`);
  return res.json();
}

const norm = (s) => s.normalize("NFKC").toLowerCase();
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const isCjk = (s) => /[\u3040-\u30ff\u3400-\u9fff]/.test(s);
const allTags = () => {
  const count = new Map();
  for (const v of state.videos) for (const t of v.tags) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
};
function remember(video) {
  const at = state.videos.findIndex((v) => v.id === video.id);
  if (at >= 0) Object.assign(state.videos[at], { tags: video.tags, bookmarked: video.bookmarked });
}

function message(title, text, label, action) {
  tg?.BackButton?.hide();
  app.className = "";
  app.replaceChildren(el("div", { class: "empty" }, el("h2", {}, title), el("p", {}, text), label && el("button", { class: "action", onclick: action }, label)));
}
function problem(e, retry) {
  console.error(e);
  if (e instanceof SignIn) return message("Open this from your bot", "This library is private. In Telegram, open your bot and tap Library, next to the message box. If you just did that, close this page and open it again.", tg?.initData && "Close this page", () => tg.close());
  if (e instanceof Missing) return message("This video isn't in your library", "It may have been deleted. Send its link to the bot to add it again.", "Go to the library", showList);
  message("The library didn't load", "Check your internet connection, then try again.", "Try again", retry);
}

// ---------- the list ----------

function matches() {
  const words = norm(state.query).split(/\s+/).filter(Boolean);
  return state.videos.filter((v) => {
    if (state.marked && !v.bookmarked) return false;
    if (state.tag && !v.tags.includes(state.tag)) return false;
    if (!words.length) return true;
    const own = norm([v.title, v.videoTitle ?? "", ...v.tags].join(" "));
    return words.every((w) => own.includes(w)) || state.hits?.some((h) => h.id === v.id);
  });
}

async function toggleBookmark(video, redraw) {
  const on = !video.bookmarked;
  video.bookmarked = on;
  redraw();
  try {
    remember((await api("", { action: "bookmark", id: video.id, on })).video);
    toast(on ? "Bookmarked" : "Bookmark removed");
  } catch (e) {
    video.bookmarked = !on;
    redraw();
    toast("That didn't save. Check your connection and try again.");
  }
}

let searchTimer, searchNo = 0;
function onSearch(value, redraw) {
  state.query = value;
  state.hits = null;
  clearTimeout(searchTimer);
  const mine = ++searchNo;
  const q = value.trim();
  state.searching = q.length >= 2 || isCjk(q);
  redraw();
  if (!state.searching) return;
  searchTimer = setTimeout(async () => {
    try {
      const { hits } = await api(`?q=${encodeURIComponent(q)}`);
      if (mine === searchNo) state.hits = hits;
    } catch {
      if (mine === searchNo) toast("Only titles and tags were searched. Check your connection.");
    }
    if (mine !== searchNo) return;
    state.searching = false;
    redraw();
  }, 450);
}

function showList() {
  document.querySelectorAll("dialog").forEach((d) => d.shut());
  tg?.BackButton?.hide();
  history.replaceState(null, "", location.pathname + location.hash);
  app.className = "";
  if (!state.videos.length) {
    app.replaceChildren(el("h1", {}, "Library"), el("div", { class: "empty" }, el("h2", {}, "Nothing saved yet"), el("p", {}, "Send a YouTube link to your bot. When it's finished, the video appears here."), tg?.initData && el("button", { class: "action", onclick: () => tg.close() }, "Go back to the chat")));
    return;
  }
  const chips = el("div", { class: "chips" });
  const results = el("div");
  const box = el("input", { class: "search", type: "search", placeholder: "Search titles, tags and text", "aria-label": "Search titles, tags and text", autocomplete: "off", enterkeyhint: "search", oninput: (e) => onSearch(e.target.value, draw) });
  box.value = state.query;
  const clearAll = () => {
    Object.assign(state, { marked: false, tag: null });
    box.value = "";
    onSearch("", draw);
  };

  function draw() {
    if (state.tag && !allTags().includes(state.tag)) state.tag = null;
    const chip = (label, on, onclick) => el("button", { class: on ? "chip on" : "chip", "aria-pressed": String(on), onclick }, label);
    chips.replaceChildren(
      chip("Bookmarked", state.marked, () => { state.marked = !state.marked; draw(); }),
      ...allTags().map((t) => chip(`#${t}`, state.tag === t, () => { state.tag = state.tag === t ? null : t; draw(); })),
      ...(state.marked || state.tag || state.query ? [el("button", { class: "link", onclick: clearAll }, "Clear all")] : []),
    );
    const found = matches();
    if (!found.length) {
      results.replaceChildren(
        state.searching
          ? el("div", { class: "empty" }, el("p", { class: "soft" }, "Searching the full text…"))
          : el("div", { class: "empty" }, el("h2", {}, "No videos match"), el("p", {}, state.marked && !state.query && !state.tag ? "You haven't bookmarked anything yet. Tap the ribbon beside a video to bookmark it." : "Try a different word, or clear the search and filters."), el("button", { class: "action", onclick: clearAll }, "Clear all")),
      );
      return;
    }
    results.replaceChildren(el("ul", { class: "list" }, found.map((v) => {
      const snippet = state.hits?.find((h) => h.id === v.id)?.snippet;
      return el("li", {},
        el("button", { class: "open", onclick: () => { state.scroll = scrollY; showVideo(v.id); } },
          el("strong", {}, v.title),
          el("span", { class: "soft" }, `${day(v.savedAt)}, ${v.minutes} min read`),
          v.tags.length > 0 && el("span", { class: "soft" }, v.tags.map((t) => `#${t}`).join("  ")),
          snippet && el("span", { class: "soft snippet" }, snippet)),
        el("button", { class: v.bookmarked ? "mark on" : "mark", "aria-pressed": String(v.bookmarked), "aria-label": `Bookmark ${v.title}`, onclick: () => toggleBookmark(v, draw) }, icon(BOOKMARK)));
    })));
  }

  draw();
  app.replaceChildren(el("h1", {}, "Library"), box, chips, results);
  scrollTo(0, state.scroll);
}

// ---------- one video ----------

const inline = (runs) => runs.map((r) => {
  let node = document.createTextNode(r.t);
  if (r.i) node = el("em", {}, node);
  if (r.b) node = el("b", {}, node);
  return node;
});

function body(blocks) {
  const out = el("div", { class: "body" });
  let stack = [];
  for (const b of blocks) {
    if (b.type === "bullet" || b.type === "number") {
      const tag = b.type === "bullet" ? "ul" : "ol";
      while (stack.length && stack.at(-1).level > b.level) stack.pop();
      if (stack.length && stack.at(-1).level === b.level && stack.at(-1).tag !== tag) stack.pop();
      if (!stack.length || stack.at(-1).level < b.level) {
        const list = el(tag, tag === "ol" && b.n > 1 ? { start: b.n } : {});
        (stack.at(-1)?.list.lastElementChild ?? out).append(list);
        stack.push({ list, tag, level: b.level });
      }
      stack.at(-1).list.append(el("li", {}, inline(b.runs)));
      continue;
    }
    stack = [];
    if (b.type !== "rule") out.append(el("p", {}, b.type === "heading" ? el("b", {}, inline(b.runs)) : inline(b.runs)));
  }
  return out;
}

function sheet(...kids) {
  const box = el("dialog", {}, ...kids);
  box.shut = () => { box.close(); box.remove(); };
  box.onclose = () => box.remove();
  box.onclick = (e) => { if (e.target === box) box.shut(); };
  document.body.append(box);
  box.showModal();
  return box;
}

// Changing the size moves everything below it, so hold the line being read where it was.
function resizeText(id) {
  const line = scrollY > 0 && [...app.querySelectorAll("h1, h2, li, .body > p")].find((n) => n.getBoundingClientRect().bottom > 0);
  const before = line && line.getBoundingClientRect().top;
  setSize(id);
  if (line) scrollBy(0, line.getBoundingClientRect().top - before);
  try {
    localStorage.setItem("text-size", id);
  } catch {
    toast("This device won't remember the size next time.");
  }
}
function openSizes() {
  const buttons = SIZES.map((s) => {
    const letter = el("b", { "aria-hidden": "true" }, "A");
    letter.style.fontSize = `${s.letter}px`;
    return el("button", { onclick: () => { resizeText(s.id); draw(); } }, letter, s.label);
  });
  const draw = () => buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(SIZES[i].id === size)));
  draw();
  const box = sheet(el("div", {}, el("header", {}, el("h2", {}, "Text size"), el("button", { class: "link", onclick: () => box.shut() }, "Done")), el("div", { class: "pick" }, buttons)));
  box.classList.add("sizes");
  box.setAttribute("aria-label", "Text size");
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el("textarea", { readonly: true });
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

async function showVideo(id) {
  app.className = "";
  app.replaceChildren(el("p", { class: "wait" }, "Opening the video…"));
  scrollTo(0, 0);
  let v;
  try {
    [v] = await Promise.all([api(`?v=${id}`), state.loaded ? null : loadList()]);
  } catch (e) {
    return problem(e, () => showVideo(id));
  }
  tg?.BackButton?.show();

  const mark = el("button", { class: "link" });
  const drawMark = () => {
    mark.className = v.bookmarked ? "link on" : "link";
    mark.setAttribute("aria-pressed", String(v.bookmarked));
    mark.replaceChildren(icon(BOOKMARK, 20), v.bookmarked ? "Bookmarked" : "Bookmark");
  };
  mark.onclick = () => toggleBookmark(v, () => { drawMark(); remember(v); });
  drawMark();

  const tags = el("div");
  async function saveTags(next, done) {
    try {
      const { video } = await api("", { action: "tags", id, tags: next });
      v.tags = video.tags;
      remember(video);
      toast(done);
    } catch {
      toast("That didn't save. Check your connection and try again.");
    }
  }
  function drawTags(adding) {
    const chips = el("div", { class: "chips" },
      v.tags.map((t) => el("button", { class: "chip", "aria-label": `Remove tag ${t}`, onclick: async () => { await saveTags(v.tags.filter((x) => x !== t), "Tag removed"); drawTags(adding); } }, `#${t}`, icon("M7 7l10 10M17 7L7 17", 14))),
      !adding && el("button", { class: "chip", onclick: () => drawTags(true) }, "Add tag"));
    if (!adding) return tags.replaceChildren(chips);
    const input = el("input", { type: "text", maxlength: 40, placeholder: "Type a tag", "aria-label": "New tag", autocomplete: "off", enterkeyhint: "done" });
    const add = async (tag) => {
      const name = tag.replace(/^#+/, "").trim();
      if (!name) return drawTags(false);
      if (v.tags.some((t) => norm(t) === norm(name))) return toast("That tag is already on this video");
      // Reuse the spelling of a tag that already exists, so "ai" and "AI" don't become two tags.
      await saveTags([...v.tags, allTags().find((t) => norm(t) === norm(name)) ?? name], "Tag added");
      drawTags(false);
    };
    const others = allTags().filter((t) => !v.tags.includes(t)).slice(0, 12);
    tags.replaceChildren(chips,
      el("form", { class: "tagform", onsubmit: (e) => { e.preventDefault(); add(input.value); } }, input, el("button", { class: "action", type: "submit" }, "Add tag")),
      ...(others.length ? [el("div", { class: "chips suggest" }, others.map((t) => el("button", { class: "chip", onclick: () => add(t) }, `#${t}`)))] : []));
    input.focus();
  }
  drawTags(false);

  const url = `https://www.youtube.com/watch?v=${id}`;
  const watch = el("a", { href: url, target: "_blank", rel: "noopener", onclick: (e) => { if (tg?.initData) { e.preventDefault(); tg.openLink(url); } } }, "Watch on YouTube");
  const sections = v.cards.map((c) => el("section", {}, c.heading && el("h2", {}, c.heading), body(c.blocks)));

  const openSections = () => {
    const box = sheet(el("h2", {}, "Sections"), ...v.cards.map((c, i) => el("button", { class: "jump", onclick: () => { box.shut(); sections[i].scrollIntoView({ behavior: "smooth" }); } }, c.heading || `Section ${i + 1}`)));
  };
  const copy = async () => {
    if (await copyText(v.markdown)) return toast("Copied. Paste it into Gamma.");
    try {
      await api("", { action: "file", id });
      toast("Copying is blocked here, so the bot sent you the file in the chat.");
    } catch {
      toast("That didn't copy. Check your connection and try again.");
    }
  };
  const askDelete = () => {
    const yes = el("button", { class: "action red", onclick: async () => {
      yes.textContent = "Deleting…";
      try {
        await api("", { action: "delete", id });
      } catch (e) {
        if (!(e instanceof Missing)) {
          yes.textContent = "Delete";
          return toast("That didn't delete. Check your connection and try again.");
        }
      }
      state.videos = state.videos.filter((x) => x.id !== id);
      showList();
      toast("Deleted");
    } }, "Delete");
    const box = sheet(el("h2", {}, "Delete this video?"), el("p", {}, "The text, its tags and its bookmark are removed for good. Making it again uses Claude credit."), el("div", { class: "pair" }, el("button", { class: "action plain", onclick: () => box.shut() }, "Keep it"), yes));
  };

  app.className = `reading${isCjk(v.title) ? " cjk" : ""}`;
  app.replaceChildren(
    el("div", { class: "top" }, el("button", { class: "link", onclick: showList }, icon(BACK, 18), "Library"), el("div", { class: "right" }, el("button", { class: "link aa", "aria-label": "Text size", onclick: openSizes }, "Aa"), mark)),
    el("h1", {}, v.title),
    el("p", { class: "soft source" }, v.videoTitle && `${v.videoTitle}. `, `${v.minutes} min read. `, watch),
    tags,
    el("div", { class: "takeaways" }, el("h2", {}, "Key takeaways"), el("ul", {}, v.takeaways.map((t) => el("li", {}, t)))),
    el("article", { class: "read" }, sections),
    el("nav", { class: "bar", "aria-label": "Video actions" }, el("button", { onclick: openSections }, "Sections"), el("button", { onclick: copy }, "Copy for Gamma"), el("button", { class: "del", onclick: askDelete }, "Delete")));
}

// ---------- start ----------

async function loadList() {
  state.videos = (await api("")).videos;
  state.loaded = true;
}
async function start() {
  const id = new URLSearchParams(location.search).get("v");
  if (id) return showVideo(id);
  try {
    await loadList();
    showList();
  } catch (e) {
    problem(e, start);
  }
}

tg?.ready();
tg?.expand?.();
try {
  tg?.setHeaderColor?.("#fbfaf7");
  tg?.setBackgroundColor?.("#fbfaf7");
} catch {}
tg?.BackButton?.onClick(showList);
start();
