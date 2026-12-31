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
