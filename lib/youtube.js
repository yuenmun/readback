const ID = /(?:youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/gi;

export function findVideoIds(text) {
  return [...new Set([...(text ?? "").matchAll(ID)].map((m) => m[1]))];
}

export const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

// YouTube's free public title lookup. A missing title should never stop the job.
export async function getTitle(id) {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl(id))}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return (await res.json()).title || null;
  } catch {}
  return null;
}
