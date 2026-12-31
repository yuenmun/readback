import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanOwnTranscript } from "../lib/text.js";

test("subtitle files lose their numbers and times, and keep the words", () => {
  assert.equal(cleanOwnTranscript("\uFEFF1\r\n00:00:01,000 --> 00:00:03,000\r\n大家好\r\n\r\n2\r\n00:00:03,000 --> 00:00:05,000\r\n{\\an8}<i>2026</i>\r\n年很特别\r\n"), "大家好\n2026\n年很特别");
  assert.equal(cleanOwnTranscript("WEBVTT\nKind: captions\nLanguage: en\n\n00:01.000 --> 00:03.000 align:start position:0%\nhello<00:01.500><c> there</c>\n\n00:03.000 --> 00:05.000\nhello there\nsecond line"), "hello there\nsecond line");
});

test("text copied from YouTube loses its times, and spoken times stay", () => {
  assert.equal(cleanOwnTranscript("0:00\nwelcome back\n0:04\nwe start at 10:30 today\n1:02:03\nbye"), "\nwelcome back\n\nwe start at 10:30 today\n\nbye".replace(/\n+/g, "\n").trim().split("\n").join("\n\n"));
  assert.equal(cleanOwnTranscript("[00:01] a\n[00:02] b\n(0:03) c\n0:04 - d"), "a\nb\nc\nd");
  const spoken = "10:30 was the start.\nThen we ate.\nThen we slept.\nThen we left.\nDone.";
  assert.equal(cleanOwnTranscript(spoken), spoken);
});
