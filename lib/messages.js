// Cuts the finished text into Telegram-sized messages, between cards where possible, and adds Telegram's bold.
const MAX = 3500; // Telegram allows 4,096 characters

function fit(card) {
  if (card.length <= MAX) return [card];
  const out = [];
  let cur = "";
  for (const line of card.split("\n").flatMap((l) => l.match(new RegExp(`.{1,${MAX}}`, "gsu")) ?? [""])) {
    if (cur && cur.length + line.length + 1 > MAX) {
      out.push(cur);
      cur = "";
    }
    cur += (cur ? "\n" : "") + line;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const toHtml = (text) =>
  text.split("\n").map((line) => {
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) return `<b>${escape(heading[1].replaceAll("**", ""))}</b>`;
    return escape(line.replace(/^(\s*)[*-]\s+/, "$1• ")).replace(/\*\*(\S.*?)\*\*(?!\*)/g, "<b>$1</b>").replace(/(?<![\w*])\*([^\s*](?:[^*<>]*[^\s*])?)\*(?![\w*])/g, "<i>$1</i>");
  }).join("\n");

export function toMessages(markdown) {
  const cards = markdown.split(/\n\s*---\s*\n/).map((c) => c.trim()).filter(Boolean).flatMap(fit);
  const out = [];
  for (const card of cards) {
    const last = out.at(-1);
    if (last && last.length + card.length + 3 <= MAX) out[out.length - 1] = `${last}\n\n\n${card}`;
    else out.push(card);
  }
  return out.map(toHtml);
}
