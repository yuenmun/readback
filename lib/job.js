import { ask } from "./claude.js";
import { NoCaptionsError, UserError } from "./errors.js";
import { createDoc } from "./gdoc.js";
import { getIndex, saveVideo } from "./library.js";
import { toMessages } from "./messages.js";
import { askForTranscript } from "./own.js";
import { refine } from "./refine.js";
import { creditsLine, fetchTranscript } from "./supadata.js";
import { libraryUrl, sendAll, sendFile, sendText } from "./telegram.js";
import { cleanTranscript, countWords } from "./text.js";
import { getTitle, watchUrl } from "./youtube.js";

const LIMIT_MS = 220_000; // Vercel stops the program at 300 seconds; the rest is for sending the messages
const FETCH_MS = 120_000;
const MAX_WORDS = 40_000; // about four hours of talking
const MIN_WORDS = 40; // for transcripts the owner sends

const fileName = (title) => `${title.replace(/[\\/:*?"<>|\n]+/g, " ").trim().slice(0, 80) || "transcript"}.md`;

const sendCard = (chatId, v, extra = "") =>
  sendText(chatId, `${v.title}\n${v.minutes} min read\n\n${v.takeaways.map((t) => `• ${t}`).join("\n\n")}${extra}`, [
    { text: "Read the full version", web_app: { url: libraryUrl(v.id) } },
  ]);

// Pass a transcript to use that instead of fetching the captions. Returns true once there is nothing left to do.
export async function runJob({ chatId, videoId, transcript: own, retry }) {
  const started = Date.now();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), LIMIT_MS);
  try {
    // A repeat link reopens the saved copy instead of spending credit again.
    const old = (await getIndex().catch(() => null))?.videos.find((v) => v.id === videoId);
    if (old) {
      await sendCard(chatId, old, "\n\nThis was already in your library, so it used no credit. To make a fresh version, delete it there and send the link again.");
      return true;
    }
    const [videoTitle, raw] = await Promise.all([
      getTitle(videoId),
      own ?? fetchTranscript(videoId, { waitUntilMs: started + FETCH_MS }),
    ]);
    const transcript = own ?? cleanTranscript(raw);
    const words = countWords(transcript);
    if (own !== undefined && words < MIN_WORDS) throw new UserError(`That transcript is under ${MIN_WORDS} words, which is too short to write notes from. Paste the rest of it here, or tap Cancel.`);
    if (words > MAX_WORDS) throw new UserError(`This transcript is ${words.toLocaleString("en")} words. The most I can handle in one go is ${MAX_WORDS.toLocaleString("en")}, about four hours of talking.`);
    await sendText(chatId, `Transcript ready: ${words.toLocaleString("en")} words${videoTitle ? ` from "${videoTitle}"` : ""}. Writing your cards now. This can take a few minutes.`);

    const result = await refine({ transcript, videoTitle, url: watchUrl(videoId), ask, signal: stop.signal });
    console.log(JSON.stringify({ videoId, words, parts: result.parts, ratio: result.ratio, usage: result.usage, seconds: (Date.now() - started) / 1000 }));

    const { title, takeaways } = result.front;
    const short = result.ratio < 0.7 ? `\n\nNote: the full version is ${Math.round(result.ratio * 100)}% of the transcript's length, under your 70% rule.` : "";
    const sendWholeFile = () => sendFile(chatId, fileName(title), result.markdown, "The full text as one file, with --- between cards for Gamma.");

    let saved;
    try {
      saved = await saveVideo({ id: videoId, title, videoTitle, takeaways, markdown: result.markdown });
    } catch (e) {
      // Finished work is never lost: if it can't be saved, it all goes into the chat instead.
      console.error("saving failed", e);
      await sendText(chatId, "I couldn't save this one to your library, so here is the full text.");
      await sendAll(chatId, toMessages(result.markdown)).finally(sendWholeFile);
      return true;
    }
    await sendCard(chatId, saved, short + (await creditsLine()));
    // Until the library has been opened once, the file comes too, in case the page doesn't open.
    if (!(await getIndex()).opened) await sendWholeFile();

    if (process.env.GOOGLE_SCRIPT_URL) {
      try {
        const url = await createDoc(title, result.markdown);
        await sendText(chatId, "Google Doc created.", [{ text: "Open the Google Doc", url }]);
      } catch (e) {
        console.error("google doc failed", e);
        await sendText(chatId, "The Google Doc couldn't be created this time. The full text is in your library.");
      }
    }
    return true;
  } catch (e) {
    await reportProblem({ chatId, videoId, error: e, timedOut: stop.signal.aborted, retry });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function reportProblem({ chatId, videoId, error, timedOut, retry }) {
  // With the owner's own transcript there is no link to send again, only a button to tap.
  const say = (text) => sendText(chatId, retry ? text.replace(/([Ss])end the link again/g, (_, s) => `${s === "S" ? "T" : "t"}ap Try again`) : text, retry);
  if (timedOut) return say("This video took longer than I'm allowed. Send the link again, or try a shorter video.");
  if (error instanceof NoCaptionsError) {
    try {
      return await askForTranscript(chatId, videoId);
    } catch (e) {
      console.error("couldn't wait for a transcript", e);
      return say("This video has no captions, so I can't process it. Try another video that has captions.");
    }
  }
  if (error instanceof UserError) return say(error.message);
  console.error("job failed", error);
  return say("Something went wrong on my side. Send the link again. If it fails twice, tell Claude Code to check the Vercel logs.");
}
