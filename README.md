# YouTube Notes Telegram Bot

Send a YouTube link to your own private Telegram bot. A few minutes later you get the key takeaways in the chat and a full, readable version of the video saved to a searchable library on your phone.

I built it with Claude Code running Opus 5.6. This page covers what it does, the prompts I used, the main code, and how to run your own copy.

| The library | A saved video |
| - | - |
| <img src="docs/images/library.jpg" width="300" alt="The library screen, with a search box, tag filters and three saved videos"> | <img src="docs/images/video.jpg" width="300" alt="A saved video, with its key takeaways and the first section"> |

The videos in these screenshots are samples I made up.

## The problem it solves

A long video is slow to get through and hard to go back to. I wanted the content as text I could skim, search and turn into slides, without copying transcripts around by hand.

I already had a prompt for the rewriting. Everything around it was manual: find the transcript, copy it, paste it into an AI chat, wait, then copy the result somewhere safe. I also wanted it to work from my phone with my Mac switched off.

With the bot, all of that is one step. I share a link to a chat.

- **It keeps the detail.** The text is at least 70% as long as the transcript, so it isn't a five-line summary.
- **It keeps everything.** Each video goes into a library with full-text search, tags and bookmarks.
- **It is ready for slides.** Sections are separated by `---`, which [Gamma](https://gamma.app) turns into cards. A button copies the whole text.
- **It is private.** The bot answers one Telegram account and ignores everyone else.

## How it works

1. You send a link to the bot.
2. [Supadata](https://supadata.ai) fetches the video's existing captions.
3. The transcript is split into parts of about 2,500 words, and Claude Opus 5.6 rewrites up to five parts at once.
4. The code counts the words. If a part comes back under 70% of its original length, Claude gets one more try.
5. The result is saved to private storage on Vercel, and the bot sends you a short message with a button that opens it inside Telegram.

## What it costs to run

- **Claude:** about US$0.55 to US$0.70 for an hour-long video, at Opus 5.6 prices in December 2026. This is the main cost.
- **Supadata:** one credit per video. The free plan has 100 a month.
- **Vercel:** it runs within the free plan's limits for one person.

Sending a link you've already saved opens the saved copy and costs nothing.

## Building it with Opus 5.6

I don't write the code myself. I described what I wanted in Claude Code, tested each version on my phone, and said what was wrong.

### The starting prompt

I got here over several rounds, and I haven't run this as a single prompt. It puts together what I asked for and a few good decisions Claude made along the way, so you can start further ahead than I did:

```text
Build me a private Telegram bot that turns YouTube videos into readable notes.

What it does
- I send a YouTube link. The bot gets the transcript, rewrites it with my prompt
  (saved in prompt.md) using the Claude API, and sends me the result.
- It must work when my computer is off, so host it on Vercel.
- Get transcripts from Supadata. Use existing captions only. If a video has none,
  tell me and stop.
- Use claude-opus-5-6. Split long transcripts into parts and run them in parallel.
- The result must be at least 70% of the transcript's length. Check this in code
  and retry a part that comes back too short.

Library
- Save every finished video, so I can find it later.
- In the chat, send only the title, the key takeaways and a button that opens the
  full text as a page inside Telegram.
- The library needs search across the full text, tags, bookmarks and delete.
- If I send a link I've already saved, open the saved copy and don't pay again.

Rules
- Only my Telegram account can use it. Refuse everyone else.
- Keep every key in Vercel's environment variables, never in the code.
- If saving fails, send me the full text in the chat so finished work isn't lost.
- Explain errors in plain words and tell me what to do next.
- Show me a mockup of each screen before you build it.
- Test everything yourself before you ask me to try it. Then give me the steps as
  taps and clicks, not terminal commands.
```

### What I asked for after using it

The first version worked, and using it showed me what was missing. These are the kinds of messages I sent next:

- "It works, but it's a long block of text and hard to read. Any suggestions?" That led to the reading page.
- "I want a place to store them so I can look back later, like a library." That led to the library, then search, tags and bookmarks.
- "Can we include a counter of how many Supadata credits are left?" That is now one line at the end of each message.
- "The new one doesn't have a link to the library, only the full text. Why?" I sent this with a screenshot, and it uncovered the bug below.

Describing what I saw worked well. I didn't need to know which part of the code was responsible.

### A bug that testing missed

My first video saved correctly, and the second one failed. The storage check had used tiny files, and Vercel Blob treats larger ones differently. Once a file passed about 1 KB, the version label it returned on reading started with `W/`, and it refused that same label on saving. The fix was one line that removes the `W/`.

The fallback did its job that day. Saving failed, so the full text arrived in the chat and I lost nothing. If you build something like this, ask Claude to test with files as large as your real ones.

## The transcript prompt

The full prompt is in [`prompt.md`](prompt.md), and you can replace it with your own. These are the lines that shape the result most:

```text
PRIMARY DIRECTIVE: Your goal is to restructure and polish the provided text, not to
summarize it.

STRICT FIDELITY: You MUST NOT introduce any information, concepts, examples, or facts
that are not explicitly present in the original transcript.

SUBSTANTIAL LENGTH REQUIREMENT: The total word count of your output must be at least 70%
of the original transcript's word count.
```

A model can't count its own words reliably, so the 70% rule is also checked in code. In my three test videos, between 14 and 61 minutes long, the results came to 92% to 101% of the transcript's length.

## The main code

### Get the transcript with Supadata

```js
async function getTranscript(videoUrl) {
  const query = new URLSearchParams({ url: videoUrl, text: "true", mode: "native" });
  const res = await fetch(`https://api.supadata.ai/v1/transcript?${query}`, {
    headers: { "x-api-key": process.env.SUPADATA_API_KEY },
  });
  if (res.status === 206) throw new Error("This video has no captions.");
  if (!res.ok) throw new Error(`Supadata returned error ${res.status}.`);
  return res.json(); // { content } or, for a large video, { jobId }
}
```

`mode: "native"` matters for your bill. The default mode listens to the audio when a video has no captions, and that costs two credits per minute. An hour-long video could use 120 credits. With `native`, it costs one.

Supadata answers with status `206` when there are no captions. That still counts as `res.ok`, so check for it first.

There is a [step-by-step version of this part](docs/get-a-transcript.md) that you can run by itself. It also covers waiting for large videos and checking your balance.

### Rewrite it with Claude

```js
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY

async function rewrite(transcript) {
  const stream = client.messages.stream({
    model: "claude-opus-5-6",
    max_tokens: 64000,
    output_config: { effort: "medium" },
    system: readFileSync("prompt.md", "utf8"),
    messages: [{ role: "user", content: `<transcript>\n${transcript}\n</transcript>` }],
  });
  const message = await stream.finalMessage();
  if (message.stop_reason !== "end_turn") throw new Error(`Claude stopped early: ${message.stop_reason}`);
  return message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
}
```

Streaming keeps the connection open while a long answer is written. The `stop_reason` check catches an answer that was cut off, which could otherwise be saved as if it were complete.

The bot's own versions are in [`lib/supadata.js`](lib/supadata.js), [`lib/claude.js`](lib/claude.js) and [`lib/refine.js`](lib/refine.js).

## Run your own copy

Follow [SETUP.md](SETUP.md). It is mostly clicking and pasting, and you don't need a terminal.

If you do use one, you'll need Node.js 22. `npm install` and then `npm test` runs the tests, which use stand-ins for every outside service, so they cost nothing.

## Before you use it

- A transcript is still the creator's work. I use this for myself. Read YouTube's and Supadata's terms before you share results or build something to sell.
- Videos without captions are refused.
- Claude can still get things wrong. Check the video before you quote it.

Supadata gives credits to people who publish tutorials, and I wrote this one for that programme.

Vincent

## Licence

[MIT](LICENSE)
