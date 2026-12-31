// Developer check: runs the real prompt on a caption file using the local Claude Code login.
// node scripts/try-prompt.mjs <captions.json3> <videoId> <output.md>
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { refine } from "../lib/refine.js";
import { cleanTranscript } from "../lib/text.js";
import { getTitle, watchUrl } from "../lib/youtube.js";

const [file, id, out] = process.argv.slice(2);
const events = JSON.parse(readFileSync(file, "utf8")).events;
const transcript = cleanTranscript(events.map((e) => (e.segs ?? []).map((s) => s.utf8).join("")).join(" ").replace(/\n/g, " "));

const ask = ({ system, user, schema }) =>
  new Promise((resolve, reject) => {
    const args = ["-p", "--model", "claude-opus-5-6", "--effort", "medium", "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence", "--system-prompt", system, "--output-format", "json"];
    if (schema) args.push("--json-schema", JSON.stringify(schema));
    const p = spawn("claude", args, { cwd: tmpdir(), stdio: ["pipe", "pipe", "inherit"] });
    let buf = "";
    p.stdout.on("data", (d) => (buf += d));
    p.on("close", () => {
      const r = JSON.parse(buf);
      if (r.is_error) return reject(new Error(r.result));
      const u = r.usage;
      resolve({ text: schema ? JSON.stringify(r.structured_output) : r.result, input: u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens, output: u.output_tokens });
    });
    p.stdin.end(user);
  });

const started = Date.now();
const r = await refine({ transcript, videoTitle: await getTitle(id), url: watchUrl(id), ask });
writeFileSync(out, r.markdown);
console.log({ words: r.sourceWords, parts: r.parts, ratio: r.ratio.toFixed(2), usage: r.usage, seconds: Math.round((Date.now() - started) / 1000), timestamps: (r.markdown.match(/\d:\d\d:\d\d/g) ?? []).length });
