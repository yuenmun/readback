import { gunzipSync, gzipSync } from "node:zlib";
import { BlobPreconditionFailedError, del, get, put } from "@vercel/blob";

export class Conflict extends Error {}

// Files over about 1 KB come back with a "weak" label, W/"abc", but Vercel only accepts "abc" when saving.
export const strongEtag = (etag) => etag?.replace(/^W\//, "");

// Private files on Vercel. Always reads the newest copy, or a bookmark could seem to undo itself for a minute.
const vercel = {
  async read(path) {
    const r = await get(path, { access: "private", useCache: false });
    if (r?.statusCode !== 200) return null;
    return { data: Buffer.from(await new Response(r.stream).arrayBuffer()), etag: strongEtag(r.blob.etag) };
  },
  async write(path, data, etag) {
    try {
      await put(path, data, { access: "private", contentType: "application/octet-stream", ...(etag ? { ifMatch: etag, allowOverwrite: true } : {}) });
    } catch (e) {
      // With no etag we expect the file not to exist yet, so "already exists" means someone else wrote it first.
      if (e instanceof BlobPreconditionFailedError || (!etag && /already exists/i.test(e.message))) throw new Conflict();
      throw e;
    }
  },
  remove: (path) => del(path),
};

let backend = vercel;
export const useBackend = (b) => (backend = b);

export function memoryBackend() {
  const files = new Map();
  let n = 0;
  const stats = { reads: 0, writes: 0 };
  return {
    files,
    stats,
    async read(p) { stats.reads++; return files.get(p) ?? null; },
    async write(p, data, etag) {
      stats.writes++;
      if ((files.get(p)?.etag ?? undefined) !== (etag ?? undefined)) throw new Conflict();
      files.set(p, { data: Buffer.from(data), etag: `e${++n}` });
    },
    async remove(p) { files.delete(p); },
  };
}

export async function readJson(path, fallback) {
  const f = await backend.read(path);
  return f ? { value: JSON.parse(gunzipSync(f.data)), etag: f.etag } : { value: fallback, etag: undefined };
}

// Changes a file safely when two things happen at once: on a clash it re-reads and tries again.
export async function updateJson(path, fallback, change) {
  for (let i = 0; ; i++) {
    const { value, etag } = await readJson(path, structuredClone(fallback));
    const result = change(value);
    try {
      await backend.write(path, gzipSync(JSON.stringify(value)), etag);
      return result;
    } catch (e) {
      if (!(e instanceof Conflict) || i >= 5) throw e;
      await new Promise((r) => setTimeout(r, 100 * 2 ** i * Math.random()));
    }
  }
}

export const removeFile = (path) => backend.remove(path);
