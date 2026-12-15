// ==========================================
// shared/lyrics.js - lyric parsing helpers
// Must match player behavior (see js/player.js render/play logic)
// ==========================================

/**
 * Parse raw lyrics text into blocks (verses/sections).
 * Rule matches player.js: split on one-or-more blank lines.
 *   window.currentLyricsArray = song.lyrics.split(/\n\s*\n/);
 * @param {string} text
 * @returns {string[]} blocks
 */
export function parseLyrics(text) {
  if (text == null) return [];
  const normalized = String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  // Match player split exactly.
  return normalized.split(/\n\s*\n/);
}

/**
 * Split a block into display lines like player.js renderLyricsToContainer.
 * - trims block for [ดนตรี] check
 * - filters out empty/whitespace-only lines for normal lyrics
 * @param {string} block
 * @returns {{isInstrumental:boolean, lines:string[]}}
 */
export function parseLyricBlock(block) {
  const clean = String(block ?? "").trim();
  if (clean === "[ดนตรี]") return { isInstrumental: true, lines: [] };
  const lines = String(block ?? "")
    .replace(/\r\n/g, "\n").replace(/\r/g, "\n")
    .split("\n")
    .filter(l => l.trim() !== "");
  return { isInstrumental: false, lines };
}

export function countLyricBlocks(text) {
  return parseLyrics(text).length;
}
