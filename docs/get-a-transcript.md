# Get a YouTube transcript in Node.js without spending credits by accident

I wanted a way to read long YouTube videos instead of watching them, so I built a small private Telegram bot called [Readback](../README.md), with Claude Code writing the code. I send it a link, it fetches the transcript, and Claude turns the transcript into notes I can read on my phone.

The first step, getting the transcript, uses [Supadata](https://supadata.ai/?ref=vincent04). This tutorial covers that step as one Node.js file with no packages to install. By the end you'll have a script that:

- prints the transcript of a YouTube video
- stops with a clear message when a video has no captions
- waits properly when Supadata needs more time
- tells you how many credits you have left

Supadata gives credits to people who publish tutorials, and I wrote this one for that programme.

## What you need

- Node.js 20.6 or newer
- A free Supadata API key. [Sign up here](https://supadata.ai/?ref=vincent04) (my referral link), no card needed. The free plan has 100 credits a month, and fetching an existing transcript costs one credit.

Make a folder with a file called `.env` in it, and put your key there:

```bash
SUPADATA_API_KEY=your_key_here
```

If the folder is a git project, add `.env` to `.gitignore` before you commit anything. Anyone who has the key can spend your credits.

## Step 1: Ask for captions that already exist

Supadata's transcript endpoint has a `mode` setting, and it affects what you pay.

- `native` only fetches captions the video already has. It costs one credit, even when it finds none.
- `generate` listens to the audio and writes a transcript with AI. It costs two credits per minute of video.
- `auto` tries `native` first and falls back to `generate`. This is the default.

With `auto`, a one-hour video that has no captions can cost 120 credits, which is more than the free plan gives you in a month. My bot always uses `native`. If a video has no captions, I would rather be told and pick another one.

Create `transcript.mjs` and start with this:

```js
const API = "https://api.supadata.ai/v1";

async function supadata(path) {
  const res = await fetch(API + path, {
    headers: { "x-api-key": process.env.SUPADATA_API_KEY },
    signal: AbortSignal.timeout(60_000),
  });
  const body = await res.json().catch(() => ({}));

  if (res.status === 206) throw new Error("This video has no captions.");
  if (res.status === 401) throw new Error("Supadata rejected the API key.");
  if (res.status === 402) throw new Error("Your last Supadata payment failed. Check billing.");
  if (res.status === 429) throw new Error(body.message ?? "You have hit a Supadata limit.");
  if (!res.ok) throw new Error(body.message ?? `Supadata returned error ${res.status}.`);

  return { status: res.status, body };
}
```

The `206` line is easy to miss. It is how Supadata says a transcript is unavailable, and because `206` is in the 200 range, `res.ok` is still `true`. If you only check `res.ok`, your code carries on with no transcript.

A `429` can mean two things. Either you're sending requests too quickly, or you've used up the month's credits. The message in the reply tells you which, so the script prints it.

## Step 2: Handle the two kinds of reply

Usually the transcript comes straight back. For a large video, Supadata may reply with status `202` and a job ID, and you ask again until the job is finished.

```js
async function getTranscript(videoUrl) {
  const query = new URLSearchParams({ url: videoUrl, text: "true", mode: "native" });
  const { status, body } = await supadata(`/transcript?${query}`);
  if (status === 202) return waitForJob(body.jobId);
  if (!body.content?.trim()) throw new Error("This video has no captions.");
  return body.content;
}

async function waitForJob(jobId) {
  const giveUpAt = Date.now() + 2 * 60_000;
  while (Date.now() < giveUpAt) {
    const { body } = await supadata(`/transcript/${jobId}`);
    if (body.status === "completed") return body.content;
    if (body.status === "failed") throw new Error(body.error?.message ?? "The job failed.");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("Supadata took longer than two minutes. Try again later.");
}
```

`URLSearchParams` encodes the video link for you, so a link with its own `?` and `&` arrives in one piece. `text: "true"` asks for plain text. Leave it out if you want each line with its start time.

The two-minute limit is there so the script can't wait forever. My bot runs on Vercel, where a function is stopped after a fixed time, so it needs to give up early enough to send me a message about it.

## Step 3: Show the credits you have left

The `/me` endpoint returns your monthly allowance and how much of it you've used.

```js
async function creditsLeft() {
  const { body } = await supadata("/me");
  return `${body.maxCredits - body.usedCredits} of ${body.maxCredits} credits left`;
}
```

My bot puts this number at the end of each finished video's message, so I can see the limit coming.

## Step 4: Put it together

```js
try {
  const videoUrl = process.argv[2];
  if (!videoUrl) throw new Error("Add a YouTube link after the file name.");

  const transcript = await getTranscript(videoUrl);
  console.log(transcript);
  console.error(`\n${transcript.split(/\s+/).length} words`);
  console.error(await creditsLeft().catch(() => "Couldn't check your credits."));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
```

The balance check has its own `catch`. If it fails, you still get the transcript you paid a credit for.

Run it with a link in quotes:

```bash
node --env-file=.env transcript.mjs "https://www.youtube.com/watch?v=VIDEO_ID"
```

The transcript goes to normal output and the extra lines go to the error output, so you can save a clean file by adding `> transcript.txt` to the end.

The word count works for languages that put spaces between words. For Chinese or Japanese, count characters instead.

## Before you build on it

A transcript is still the creator's work. My bot is for my own use, and only I can open it. If you want to sell something built on other people's videos, read YouTube's terms and Supadata's terms first.

## Where I took it next

In my bot, the transcript goes to Claude in chunks of about 2,500 words, and the finished notes are saved to a small library I can search. Saving each result also saves credits. When I send a link I've used before, the bot opens the saved copy and doesn't call Supadata at all. If you add one thing to this script, I'd start with that.

Vincent
