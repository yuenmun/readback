// Transcripts the owner sends themselves, for videos without captions.
// waiting.gz holds the one being collected: which video, the pieces so far, and whether it is being written now.
import { UserError } from "./errors.js";
import { runJob } from "./job.js";
import { readJson, updateJson } from "./storage.js";
import { downloadFile, sendText, telegram } from "./telegram.js";
import { cleanOwnTranscript } from "./text.js";

const FILE = "waiting.gz";
const EMPTY = { videoId: null, parts: [], at: 0, running: 0, statusId: null };
const LONG = 300; // characters; anything shorter is chat, unless a transcript is already coming in
const KEEP_MS = 24 * 3600_000;
const RUN_MS = 6 * 60_000; // Vercel stops a job at five minutes, so an older one has died
const MAX_FILE = 2_000_000;
const TYPES = /\.(txt|md|srt|vtt)$/i;

const isRunning = (w) => Date.now() - w.running < RUN_MS;
const fresh = (w) => Date.now() - w.at < KEEP_MS && (w.videoId || w.parts.length);
const reset = (w, next = {}) => Object.assign(w, structuredClone(EMPTY), { at: Date.now() }, next);
const change = (fn) => updateJson(FILE, EMPTY, fn);
async function waiting() {
  const { value } = await readJson(FILE, EMPTY);
  return fresh(value) ? value : null;
}

const cancel = (id) => ({ text: "Cancel", callback_data: `cancel:${id ?? ""}` });
const write = (id, text = "Write the notes") => ({ text, callback_data: `write:${id}` });
const BUSY = "I'm still writing the notes for your last transcript. Send this again when they arrive.";
const ASK = "If you have a transcript, paste it here or send it as a .txt, .md, .srt or .vtt file, and I'll write the notes.";

// Called when a video turns out to have no captions.
export async function askForTranscript(chatId, videoId) {
  await change((w) => void reset(w, { videoId }));
  await sendText(chatId, `This video has no captions. ${ASK}`, [cancel(videoId)]);
}

// Decides whether a message belongs to a transcript. Only touches storage, so Telegram gets its answer quickly
// and sends the next piece of a long paste after this one is safely kept.
export async function intake(next) {
  if (next.doc && (TYPES.test(next.doc.file_name ?? "") || !next.videoIds.length)) return { ...next, action: "file" };
  const { raw, videoIds, messageId } = next;
  if (!raw || raw.startsWith("/")) return next;
  const w = await waiting();
  const long = raw.length >= LONG;

  if (videoIds.length && !(w && long)) {
    if (!w || videoIds.length > 1 || isRunning(w)) return next;
    const [videoId] = videoIds;
    if (w.videoId === videoId) return { ...next, action: "status" };
    if (!w.videoId) {
      await change((x) => void (x.videoId = videoId));
      return { ...next, action: "status" };
    }
    await change((x) => void reset(x)); // a different link means the last video was given up on
    return next;
  }

  if (!long && !w?.parts.length) return w && !isRunning(w) ? { ...next, action: "status" } : next;
  if (w && isRunning(w)) return long ? { ...next, action: "reply", credits: false, text: BUSY } : next;
  await change((x) => {
    if (!fresh(x)) reset(x);
    x.at = Date.now();
    x.parts = [...x.parts.filter((p) => p.n !== messageId), { n: messageId, text: raw }];
  });
  return { ...next, action: "status", piece: messageId };
}

export async function sendStatus({ chatId, piece }, waitMs = Number(process.env.PASTE_WAIT_MS ?? 4000)) {
  // A long paste arrives as several messages, so answer once, after the last of them.
  if (piece) await new Promise((r) => setTimeout(r, waitMs));
  const w = await waiting();
  if (!w || isRunning(w) || (piece && w.parts.at(-1)?.n !== piece)) return;
  if (w.statusId) await telegram("deleteMessage", { chat_id: chatId, message_id: w.statusId }).catch(() => {});
  const size = w.parts.reduce((n, p) => n + p.text.length, 0).toLocaleString("en");
  let sent;
  if (!w.parts.length) sent = await sendText(chatId, `I'm waiting for the transcript of a video with no captions. ${ASK}`, [cancel(w.videoId)]);
  else if (!w.videoId) sent = await sendText(chatId, `That looks like a transcript. Got ${size} characters so far. Now send the video's YouTube link, so I know which video it belongs to.`, [cancel()]);
  else sent = await sendText(chatId, `Got ${size} characters so far. Paste more, or tap the button when that's everything.`, [write(w.videoId), cancel(w.videoId)]);
  await change((x) => void (x.statusId = sent.message_id));
}

export async function takeFile({ chatId, doc, videoIds, messageId }) {
  try {
    if (!TYPES.test(doc.file_name ?? "")) throw new UserError("I can read .txt, .md, .srt and .vtt files. Save the transcript as one of those and send it again.");
    if (doc.file_size > MAX_FILE) throw new UserError("That file is over 2 MB, which is too big for a transcript. Check that it's the right file.");
    if (videoIds.length > 1) throw new UserError("I found more than one link with that file. Send it again with only its own video's link.");
    const w = await waiting();
    if (w && isRunning(w)) throw new UserError(BUSY);
    const text = decode(await downloadFile(doc.file_id));
    if (!text.trim()) throw new UserError("That file is empty. Check it and send it again.");
    const videoId = videoIds[0] ?? w?.videoId ?? null;
    await change((x) => void reset(x, { videoId, statusId: w?.statusId ?? null, parts: [{ n: messageId, text }] }));
    return videoId ? await writeNotes(chatId, videoId) : await sendStatus({ chatId });
  } catch (e) {
    if (!(e instanceof UserError)) console.error("file failed", e);
    await sendText(chatId, e instanceof UserError ? e.message : "I couldn't open that file. Send it again.");
  }
}

function decode(bytes) {
  const type = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    return new TextDecoder(type, { fatal: true }).decode(bytes);
  } catch {
    throw new UserError("I couldn't read the characters in that file. Save it as UTF-8 text and send it again, or paste the transcript here.");
  }
}

export async function pressButton({ chatId, queryId, messageId, data }) {
  const [what, id] = data.split(":");
  const answer = (text) => telegram("answerCallbackQuery", { callback_query_id: queryId, ...(text && { text }) }).catch(() => {});
  const w = await waiting();
  if (!w || (w.videoId ?? "") !== id || isRunning(w)) return answer(w && isRunning(w) ? "I'm already writing these notes." : "That transcript is no longer waiting. Send the video's link to start again.");
  await answer();
  if (what === "cancel") {
    await change((x) => void reset(x));
    await telegram("editMessageText", { chat_id: chatId, message_id: messageId, text: "Cancelled. Nothing was saved." }).catch(() => {});
    return;
  }
  if (what === "write") {
    // Taking the buttons away stops a second tap.
    await telegram("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId }).catch(() => {});
    await writeNotes(chatId, id);
  }
}

async function writeNotes(chatId, videoId) {
  // Marking it as running and reading the pieces happen together, so two taps can't both start.
  const parts = await change((w) => {
    if (w.videoId !== videoId || !w.parts.length || isRunning(w)) return null;
    w.running = Date.now();
    return w.parts;
  });
  if (!parts) return;
  const transcript = cleanOwnTranscript([...parts].sort((a, b) => a.n - b.n).map((p) => p.text).join("\n"));
  let done = false;
  try {
    // The transcript is kept until the notes are finished, so a failure never means pasting it again.
    done = await runJob({ chatId, videoId, transcript, retry: [write(videoId, "Try again"), cancel(videoId)] });
  } finally {
    await change((w) => void (w.videoId === videoId && (done ? reset(w) : (w.running = 0))));
  }
}
