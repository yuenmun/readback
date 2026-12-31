import { isOwner } from "../lib/auth.js";
import { deleteVideo, getIndex, getVideo, markOpened, search, setBookmark, setTags } from "../lib/library.js";
import { sendFile } from "../lib/telegram.js";

const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
const validId = (id) => /^[\w-]{11}$/.test(id ?? "");
const signedIn = (request) => isOwner(request.headers.get("x-telegram-init-data"));

async function guard(request, work) {
  if (!signedIn(request)) return json({ error: "signin" }, 401);
  try {
    return await work();
  } catch (e) {
    console.error("library failed", e);
    return json({ error: "failed" }, 500);
  }
}

export const GET = (request) =>
  guard(request, async () => {
    const q = new URL(request.url).searchParams;
    if (q.has("v")) {
      const video = validId(q.get("v")) && (await getVideo(q.get("v")));
      return video ? json(video) : json({ error: "missing" }, 404);
    }
    if (q.has("q")) return json({ hits: await search(q.get("q").slice(0, 200)) });
    const index = await getIndex();
    if (!index.opened) await markOpened();
    return json({ videos: index.videos });
  });

export const POST = (request) =>
  guard(request, async () => {
    const body = await request.json();
    if (!validId(body.id)) return json({ error: "missing" }, 404);
    if (body.action === "delete") return (await deleteVideo(body.id)) ? json({ ok: true }) : json({ error: "missing" }, 404);
    if (body.action === "file") {
      const video = await getVideo(body.id);
      if (!video) return json({ error: "missing" }, 404);
      await sendFile(process.env.ALLOWED_TELEGRAM_ID, `${video.title.replace(/[\\/:*?"<>|\n]+/g, " ").slice(0, 80)}.md`, video.markdown, "The full text, with --- between cards for Gamma.");
      return json({ ok: true });
    }
    const video = body.action === "bookmark" ? await setBookmark(body.id, body.on) : body.action === "tags" ? await setTags(body.id, body.tags) : null;
    return video ? json({ video }) : json({ error: "missing" }, 404);
  });
