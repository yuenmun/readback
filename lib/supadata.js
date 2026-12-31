import { NoCaptionsError, UserError } from "./errors.js";
import { watchUrl } from "./youtube.js";

const BASE = "https://api.supadata.ai/v1/transcript";

async function call(url) {
  const res = await fetch(url, {
    headers: { "x-api-key": process.env.SUPADATA_API_KEY },
    signal: AbortSignal.timeout(60000),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 206) throw new NoCaptionsError();
  if (res.status === 401) throw new UserError("Supadata rejected its key. Check SUPADATA_API_KEY in Vercel, then redeploy.");
  if (res.status === 402) throw new UserError("Your Supadata credits have run out for this month. Check your balance at supadata.ai.");
  if (res.status === 429) throw new UserError("Supadata's limit was reached. Wait a minute and send the link again. If it keeps happening, your monthly credits may be used up.");
  if (res.status === 403 || res.status === 404) throw new UserError("That video can't be opened. It may be private, deleted, age-restricted or members-only.");
  if (!res.ok) throw new UserError(`Supadata couldn't fetch the transcript (${body.message || `error ${res.status}`}). Try the link again in a few minutes.`);
  return { status: res.status, body };
}

// "\n\n87 of 100 videos left on Supadata this month." or nothing: the count is a nicety and must never hold up a video.
export async function creditsLine() {
  try {
    const res = await fetch("https://api.supadata.ai/v1/me", { headers: { "x-api-key": process.env.SUPADATA_API_KEY }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`error ${res.status}`);
    const { maxCredits, usedCredits } = await res.json();
    if (!Number.isFinite(maxCredits) || !Number.isFinite(usedCredits)) throw new Error("no numbers in the reply");
    const left = Math.max(0, Math.floor(maxCredits - usedCredits));
    return `\n\n${left.toLocaleString("en")} of ${maxCredits.toLocaleString("en")} videos left on Supadata this month.`;
  } catch (e) {
    console.error("supadata balance check failed", e);
    return "";
  }
}

function toText(content) {
  const text = Array.isArray(content) ? content.map((c) => c.text).join(" ") : content;
  if (!text?.trim()) throw new NoCaptionsError();
  return text;
}

// Always "native": existing captions only. Other modes listen to the audio and cost 2 credits a minute.
export async function fetchTranscript(videoId, { waitUntilMs }) {
  const q = new URLSearchParams({ url: watchUrl(videoId), text: "true", mode: "native" });
  const { status, body } = await call(`${BASE}?${q}`);
  if (status === 202 || body.jobId) return waitForJob(body.jobId, waitUntilMs);
  return toText(body.content);
}

async function waitForJob(jobId, waitUntilMs) {
  while (Date.now() < waitUntilMs) {
    const { body } = await call(`${BASE}/${encodeURIComponent(jobId)}`);
    if (body.status === "completed") return toText(body.content);
    if (body.status === "failed") {
      if (body.error?.error === "transcript-unavailable") throw new NoCaptionsError();
      throw new UserError(`Supadata couldn't transcribe this video${body.error?.message ? ` (${body.error.message})` : ""}.`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new UserError("Supadata took too long to fetch this transcript. Send the link again in a few minutes.");
}
