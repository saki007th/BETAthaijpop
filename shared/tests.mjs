import { parseLyrics, parseLyricBlock, countLyricBlocks } from "../shared/lyrics.js";
import { normalizeSong, validateSong } from "../shared/schema.js";

function assert(name, cond) {
  if (!cond) throw new Error(name);
  console.log("OK -", name);
}

const samples = [
  {
    name: "basic 3-line blocks",
    text: "JP1\nRO1\nTH1\n\nJP2\nRO2\nTH2",
    expectedBlocks: 2,
    expectedLines0: 3,
  },
  {
    name: "blank lines with spaces and CRLF",
    text: "JP1\r\nRO1\r\nTH1\r\n \r\n\r\nJP2\r\nRO2\r\nTH2\r\n",
    expectedBlocks: 2,
    expectedLines0: 3,
  },
  {
    name: "instrumental + dual lyric line",
    text: "[ดนตรี]\n\nJP1 || JP1b\nRO1\nTH1",
    expectedBlocks: 2,
    instrumental1: true,
    expectedLines1: 3,
  }
];

for (const s of samples) {
  const blocks = parseLyrics(s.text);
  assert(s.name + " block count", blocks.length === s.expectedBlocks);
  const b0 = parseLyricBlock(blocks[0]);
  assert(s.name + " first block lines", b0.lines.length === s.expectedLines0);
  if (s.instrumental1) {
    const b1 = parseLyricBlock(blocks[1]);
    assert(s.name + " instrumental", b1.isInstrumental === true);
  }
  if (s.expectedLines1) {
    const b1 = parseLyricBlock(blocks[1]);
    assert(s.name + " second lines", b1.lines.length === s.expectedLines1);
  }
}

assert("countLyricBlocks", countLyricBlocks("a\n\nb\n\nc") === 3);

const oldSong = { title: "Old", lyrics: "a\n\nb" }; // missing many fields
const n = normalizeSong(oldSong, "x1");
assert("normalize keeps title", n.title === "Old");
assert("normalize default arrays", Array.isArray(n.timestamps) && Array.isArray(n.covers));
assert("normalize default hasMv true", n.hasMv === true);
assert("normalize default plays 0", n.plays === 0);

const bad = validateSong({ title: "", lyrics: "", audioPath: "not-youtube" });
assert("validate catches errors", bad.ok === false && bad.errors.length >= 3);

const good = validateSong({ title: "T", artist: "A", audioPath: "https://youtu.be/abcdefghijk", lyrics: "a\n\nb" });
assert("validate accepts good", good.ok === true);

console.log("All tests passed.");
