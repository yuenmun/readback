// Breaks the finished text into simple pieces (headings, paragraphs, list items) for the reading page and Google Docs.
function runs(s) {
  const out = [];
  for (const bold of s.split(/(\*\*\S.*?\*\*(?!\*))/).filter(Boolean)) {
    const b = /^\*\*.*\*\*$/.test(bold);
    for (const it of (b ? bold.slice(2, -2) : bold).split(/((?<![\w*])\*[^\s*](?:[^*]*[^\s*])?\*(?![\w*]))/).filter(Boolean)) {
      const i = /^\*[^*]+\*$/.test(it);
      out.push({ t: i ? it.slice(1, -1) : it, ...(b && { b: true }), ...(i && { i: true }) });
    }
  }
  return out;
}

export function toBlocks(markdown) {
  const blocks = [];
  for (const line of markdown.split("\n")) {
    if (!line.trim()) continue;
    let m;
    if (/^\s*---+\s*$/.test(line)) blocks.push({ type: "rule" });
    else if ((m = line.match(/^(#{1,6})\s+(.*)$/))) blocks.push({ type: "heading", level: m[1].length, runs: [{ t: m[2].replaceAll("**", "") }] });
    else if ((m = line.match(/^(\s*)[*•-]\s+(.*)$/))) blocks.push({ type: "bullet", level: Math.min(4, Math.floor(m[1].length / 2)), runs: runs(m[2]) });
    else if ((m = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/))) blocks.push({ type: "number", n: Number(m[2]), level: Math.min(4, Math.floor(m[1].length / 2)), runs: runs(m[3]) });
    else blocks.push({ type: "text", runs: runs(line.trim()) });
  }
  return blocks;
}

export function toCards(markdown) {
  return markdown.split(/\n\s*---\s*\n/).map((c) => c.trim()).filter(Boolean).map((c) => {
    const blocks = toBlocks(c);
    const heading = blocks[0]?.type === "heading" ? blocks.shift().runs[0].t : "";
    return { heading, blocks };
  });
}
