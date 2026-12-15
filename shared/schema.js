// ==========================================
// shared/schema.js - song normalization/validation
// Keep old songs readable; never drop unknown fields on normalize.
// ==========================================

export const SCHEMA_VERSION = 1;

export const SONG_FIELDS = [
  "title", "artist", "audioPath", "hasMv", "lyrics", "timestamps", "singers", "overlapEnds", "covers", "createdAt", "plays", "seconds"
];

function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function asString(v, fallback = "") {
  if (v == null) return fallback;
  return String(v);
}

function asBool(v, fallback = true) {
  if (typeof v === "boolean") return v;
  return fallback;
}

function asNumber(v, fallback = 0) {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asNullableNumberArray(v) {
  if (!Array.isArray(v)) return [];
  return v.map(x => (typeof x === "number" && Number.isFinite(x)) ? x : (x == null ? null : null));
}

function asStringArray(v) {
  if (!Array.isArray(v)) return [];
  return v.map(x => (x == null ? "" : String(x)));
}

export function normalizeCover(raw) {
  const c = isObject(raw) ? { ...raw } : {};
  return {
    ...c,
    coverId: asString(c.coverId, ""),
    coverArtist: asString(c.coverArtist, ""),
    audioPath: asString(c.audioPath, ""),
    timestamps: Array.isArray(c.timestamps) ? asNullableNumberArray(c.timestamps) : (c.timestamps == null ? null : []),
    singers: Array.isArray(c.singers) ? asStringArray(c.singers) : (c.singers == null ? null : []),
    overlapEnds: Array.isArray(c.overlapEnds) ? asNullableNumberArray(c.overlapEnds) : (c.overlapEnds == null ? [] : [])
  };
}

export function normalizeSong(raw, id) {
  const s = isObject(raw) ? { ...raw } : {};
  const normalized = {
    ...s,
    title: asString(s.title, ""),
    artist: asString(s.artist, ""),
    audioPath: asString(s.audioPath, ""),
    hasMv: asBool(s.hasMv, true),
    lyrics: asString(s.lyrics, ""),
    timestamps: asNullableNumberArray(s.timestamps),
    singers: asStringArray(s.singers),
    overlapEnds: asNullableNumberArray(s.overlapEnds),
    covers: Array.isArray(s.covers) ? s.covers.map(normalizeCover) : [],
    createdAt: (typeof s.createdAt === "number" && Number.isFinite(s.createdAt)) ? s.createdAt : (s.createdAt ?? null),
    plays: asNumber(s.plays, 0),
    seconds: asNumber(s.seconds, 0)
  };
  if (id != null) normalized.id = String(id);
  else if (s.id != null) normalized.id = String(s.id);
  return normalized;
}

export function stripUndefinedDeep(value) {
  if (Array.isArray(value)) return value.map(stripUndefinedDeep);
  if (isObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out;
  }
  return value;
}

function isYoutubeUrl(url) {
  const s = String(url || "");
  return /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/.test(s);
}

export function validateSong(input, options = {}) {
  const errors = [];
  const song = normalizeSong(input, input?.id);
  const requireLyrics = options.requireLyrics !== false;
  const requireTitle = options.requireTitle !== false;
  const requireAudio = options.requireAudio !== false;

  if (requireTitle && !song.title.trim()) errors.push("กรุณากรอกชื่อเพลง");
  if (requireAudio && !song.audioPath.trim()) errors.push("กรุณากรอกลิงก์ YouTube");
  if (requireAudio && song.audioPath.trim() && !isYoutubeUrl(song.audioPath)) errors.push("ลิงก์ YouTube ไม่ถูกต้อง");
  if (requireLyrics && !song.lyrics.trim()) errors.push("กรุณากรอกเนื้อเพลง");

  if (!Array.isArray(song.timestamps)) errors.push("timestamps ต้องเป็นรายการ");
  if (!Array.isArray(song.singers)) errors.push("singers ต้องเป็นรายการ");
  if (!Array.isArray(song.overlapEnds)) errors.push("overlapEnds ต้องเป็นรายการ");
  if (!Array.isArray(song.covers)) errors.push("covers ต้องเป็นรายการ");

  song.covers.forEach((c, i) => {
    if (!isObject(c)) { errors.push(`cover #${i + 1} รูปแบบไม่ถูกต้อง`); return; }
    if (c.audioPath && !isYoutubeUrl(c.audioPath)) errors.push(`cover #${i + 1} ลิงก์ YouTube ไม่ถูกต้อง`);
  });

  // numeric sanity (do not block legacy missing values; normalize already fixed)
  if (!(typeof song.plays === "number" && Number.isFinite(song.plays) && song.plays >= 0)) errors.push("plays ไม่ถูกต้อง");
  if (!(typeof song.seconds === "number" && Number.isFinite(song.seconds) && song.seconds >= 0)) errors.push("seconds ไม่ถูกต้อง");

  return { ok: errors.length === 0, errors, song: stripUndefinedDeep(song) };
}

export function makeSongForCreate(input) {
  const base = normalizeSong(input);
  return stripUndefinedDeep({
    title: base.title.trim(),
    artist: base.artist.trim(),
    audioPath: base.audioPath.trim(),
    hasMv: base.hasMv !== false,
    lyrics: base.lyrics,
    timestamps: Array.isArray(base.timestamps) ? base.timestamps : [],
    singers: Array.isArray(base.singers) ? base.singers : [],
    overlapEnds: Array.isArray(base.overlapEnds) ? base.overlapEnds : [],
    covers: Array.isArray(base.covers) ? base.covers : [],
    createdAt: typeof base.createdAt === "number" ? base.createdAt : Date.now(),
    plays: typeof base.plays === "number" ? base.plays : 0,
    seconds: typeof base.seconds === "number" ? base.seconds : 0
  });
}

export function makeSongForUpdate(input) {
  // never touch plays/seconds/createdAt unless explicitly requested by caller (not here)
  const base = normalizeSong(input);
  return stripUndefinedDeep({
    title: base.title.trim(),
    artist: base.artist.trim(),
    audioPath: base.audioPath.trim(),
    hasMv: base.hasMv !== false,
    lyrics: base.lyrics,
    timestamps: Array.isArray(base.timestamps) ? base.timestamps : [],
    singers: Array.isArray(base.singers) ? base.singers : [],
    overlapEnds: Array.isArray(base.overlapEnds) ? base.overlapEnds : [],
    covers: Array.isArray(base.covers) ? base.covers : []
  });
}
