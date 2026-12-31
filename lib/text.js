// Counting and splitting text in any language (Chinese and Japanese have no spaces).
const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

export function countWords(text) {
  let n = 0;
  for (const s of segmenter.segment(text)) if (s.isWordLike) n++;
  return n;
}

export function cleanTranscript(text) {
  return text
    .replace(/\d{1,2}:\d{2}:\d{2}[.,]\d{3}(\s*-->\s*\d{1,2}:\d{2}:\d{2}[.,]\d{3})?/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

const CUE = /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->.*$/;
const STAMP = /^\s*[[(]?(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?[\])]?(?=\s|$)\s*(?:[-–]\s+)?/;

// Transcripts people send themselves: subtitle files, text copied from YouTube, or plain text.
export function cleanOwnTranscript(text) {
  let lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  if (lines.some((l) => CUE.test(l))) {
    lines = lines
      .filter((l, i) => !CUE.test(l) && !(/^\s*\d+\s*$/.test(l) && CUE.test(lines[i + 1] ?? "")) && !/^(WEBVTT|Kind:|Language:|NOTE\b)/.test(l))
      .map((l) => l.replace(/<[^>]*>|\{\\[^}]*\}/g, "").trim())
      .filter(Boolean)
      // Automatic captions repeat each line as the next one scrolls in.
      .filter((l, i, all) => l !== all[i - 1]);
  } else {
    // Times at the start of lines are only stamps when most lines, or every other one, have them. Otherwise they were spoken.
    const full = lines.filter((l) => l.trim());
    if (full.length >= 4 && full.filter((l) => STAMP.test(l)).length >= full.length * 0.4) lines = lines.map((l) => l.replace(STAMP, ""));
  }
  return cleanTranscript(lines.join("\n").replace(/\n{3,}/g, "\n\n"));
}

// Splits into parts of roughly equal length, at a sentence end where there is one nearby.
export function splitTranscript(text, maxWords = 2500) {
  const parts = Math.max(1, Math.ceil(countWords(text) / maxWords));
  if (parts === 1) return [text];
  const target = Math.ceil(countWords(text) / parts);
  const out = [];
  let start = 0;
  let words = 0;
  for (const s of segmenter.segment(text)) {
    if (s.isWordLike) words++;
    if (out.length === parts - 1 || words < target) continue;
    const sentenceEnd = /[.!?。！？\n]/.test(s.segment);
    const forced = words >= target + 80 && !s.isWordLike;
    const hardStop = words >= target + 200;
    if (sentenceEnd || forced || hardStop) {
      const end = s.index + s.segment.length;
      out.push(text.slice(start, end));
      start = end;
      words = 0;
    }
  }
  if (text.slice(start).trim()) out.push(text.slice(start));
  return out;
}
