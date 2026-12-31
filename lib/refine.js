import { readFileSync } from "node:fs";
import { countWords, splitTranscript } from "./text.js";

export const PROMPT = readFileSync(new URL("../prompt.md", import.meta.url), "utf8");
export const MIN_RATIO = 0.7;
const PARALLEL = 5;

const FRONT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "takeaways", "books", "websites", "tools"],
  properties: {
    title: { type: "string" },
    takeaways: { type: "array", items: { type: "string" } },
    books: { type: "array", items: { type: "string" } },
    websites: { type: "array", items: { type: "string" } },
    tools: { type: "array", items: { type: "string" } },
  },
};

function partRequest(part, i, n, words, shortfall) {
  return `${n > 1 ? `This is part ${i + 1} of ${n} of one transcript. The other parts are handled separately.\n` : ""}Write only the main topic cards for the transcript below. The Title Card, Executive Summary and Mentioned Resources cards are added separately, so leave them out.
Start each card with its ## heading, without a "Card 3:" style label, and put --- on its own line between cards.
Write in the same language as the transcript.
The transcript is ${words} words long, so these cards need at least ${Math.ceil(words * 0.75)} words in total. Reach that by keeping the speaker's detail, examples and reasoning, never by padding or repeating.${shortfall ? `\nAn earlier attempt came to only ${shortfall} words, which is too short. Keep more of what was said.` : ""}

<transcript>
${part}
</transcript>`;
}

const tidyCards = (text) =>
  text.replace(/\r/g, "").replace(/^\s*(---\s*\n)+/, "").replace(/(\n\s*---\s*)+$/, "").trim();

async function inBatches(items, size, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i], i);
      }
    }),
  );
  return results;
}

const bullets = (list) => list.map((t) => `* ${t}`).join("\n");

export function assemble({ front, cards, videoTitle, url }) {
  const out = [
    `# ${front.title}\n\nSource: ${videoTitle ? `${videoTitle} - ` : ""}${url}`,
    `## Executive Summary\n\n**Key Takeaways**\n\n${bullets(front.takeaways)}`,
    cards,
  ];
  const resources = [["Books", front.books], ["Websites", front.websites], ["Tools", front.tools]].filter(([, l]) => l.length);
  if (resources.length) out.push(`## Mentioned Resources\n\n${resources.map(([k, l]) => `* **${k}:** ${l.join(", ")}`).join("\n")}`);
  return out.join("\n\n---\n\n") + "\n";
}

export async function refine({ transcript, videoTitle, url, ask, signal }) {
  const usage = { input: 0, output: 0 };
  const run = async (req) => {
    const r = await ask({ system: PROMPT, signal, ...req });
    usage.input += r.input ?? 0;
    usage.output += r.output ?? 0;
    return r.text;
  };

  const parts = splitTranscript(transcript);
  const refined = await inBatches(parts, PARALLEL, async (part, i) => {
    const words = countWords(part);
    const first = tidyCards(await run({ user: partRequest(part, i, parts.length, words) }));
    const got = countWords(first);
    if (got >= words * MIN_RATIO) return first;
    const second = tidyCards(await run({ user: partRequest(part, i, parts.length, words, got) }));
    return countWords(second) > got ? second : first;
  });
  const cards = refined.join("\n\n---\n\n");

  const front = JSON.parse(
    await run({
      schema: FRONT_SCHEMA,
      user: `The main topic cards for this video are finished and shown below. Supply only the remaining pieces, using nothing that isn't in the cards and writing in the same language as the cards:
- title: the concise, descriptive title for the Title Card
- takeaways: the 3 to 5 most crucial takeaways, one sentence each, no bullet symbols
- books, websites, tools: those mentioned by name; leave a list empty if there are none

<cards>
${cards}
</cards>`,
    }),
  );
  front.takeaways = front.takeaways.slice(0, 5);

  const sourceWords = countWords(transcript);
  return {
    front,
    markdown: assemble({ front, cards, videoTitle, url }),
    ratio: countWords(cards) / sourceWords,
    sourceWords,
    parts: parts.length,
    usage,
  };
}
