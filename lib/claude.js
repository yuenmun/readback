import Anthropic from "@anthropic-ai/sdk";
import { UserError } from "./errors.js";

let client;

// One Claude request. Returns the text and what it used.
export async function ask({ system, user, schema, signal }) {
  client ??= new Anthropic({ maxRetries: 4 });
  try {
    const stream = client.messages.stream(
      {
        model: "claude-opus-5-6",
        max_tokens: 64000,
        output_config: { effort: "medium", ...(schema && { format: { type: "json_schema", schema } }) },
        system,
        messages: [{ role: "user", content: user }],
      },
      { signal },
    );
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new UserError("Claude declined to process this video's content.");
    if (msg.stop_reason !== "end_turn") throw new UserError(`Claude stopped early (${msg.stop_reason}). Send the link again.`);
    return {
      text: msg.content.filter((b) => b.type === "text").map((b) => b.text).join(""),
      input: msg.usage.input_tokens,
      output: msg.usage.output_tokens,
    };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new UserError("Claude rejected its key. Check ANTHROPIC_API_KEY in Vercel, then redeploy.");
    if (e instanceof Anthropic.RateLimitError) throw new UserError("Claude's rate limit was reached. Wait a few minutes and send the link again.");
    if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) throw new UserError("Your Claude API credit has run out. Check Billing in the Claude Console.");
    throw e;
  }
}
