import { db, doc, getDocs, getDoc, setDoc, collection, increment, updateDoc } from "./common.js";
import { normalizeSong, validateSong, stripUndefinedDeep } from "../../shared/schema.js";

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportBackup({ includeSongs = true, includeSettings = true } = {}) {
  const out = { exportedAt: new Date().toISOString(), app: "Ultimate-JP-Mix", schema: 1 };
  if (includeSongs) {
    const snap = await getDocs(collection(db, "songs"));
    out.songs = [];
    snap.forEach(d => out.songs.push({ id: d.id, ...d.data() }));
  }
  if (includeSettings) {
    out.settings = {};
    // try collection read; fallback to known docs
    try {
      const snap = await getDocs(collection(db, "settings"));
      snap.forEach(d => { out.settings[d.id] = d.data(); });
    } catch (e) {
      const known = ["singerColors", "discord"];
      for (const id of known) {
        try {
          const s = await getDoc(doc(db, "settings", id));
          if (s.exists()) out.settings[id] = s.data();
        } catch {}
      }
    }
  }
  return out;
}

export function validateBackupPayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object") return { ok: false, errors: ["ไฟล์ backup ไม่ถูกต้อง"] };
  if (payload.songs && !Array.isArray(payload.songs)) errors.push("songs ต้องเป็น array");
  if (payload.settings && typeof payload.settings !== "object") errors.push("settings ต้องเป็น object");
  // no userData allowed
  if (payload.userData) errors.push("ไฟล์นี้มี userData ซึ่งระบบแอดมินใหม่ไม่รองรับการนำเข้า userData (เพื่อความปลอดภัยของข้อมูลผู้ใช้)");
  const songs = Array.isArray(payload.songs) ? payload.songs : [];
  songs.forEach((s, i) => {
    const v = validateSong(s, { requireLyrics: false, requireAudio: false, requireTitle: false });
    // only structural issues; allow old incomplete records? better flag
    if (!v.ok) errors.push(`songs[${i}] (${s?.id || s?.title || "?"}): ${v.errors.join(", ")}`);
  });
  return { ok: errors.length === 0, errors, songsCount: songs.length, settingsCount: payload.settings ? Object.keys(payload.settings).length : 0 };
}

export async function dryRunImport(payload) {
  const v = validateBackupPayload(payload);
  if (!v.ok) return { ok: false, errors: v.errors };
  const plan = { createSongs: 0, overwriteSongs: 0, settingsDocs: 0, details: [] };
  const songs = Array.isArray(payload.songs) ? payload.songs : [];
  for (const s of songs) {
    if (!s.id) { plan.createSongs++; plan.details.push(`สร้างเพลงใหม่: ${s.title || "(ไม่มีชื่อ)"}`); continue; }
    const existing = await getDoc(doc(db, "songs", s.id));
    if (existing.exists()) { plan.overwriteSongs++; plan.details.push(`เขียนทับเพลง: ${s.title || s.id} (${s.id})`); }
    else { plan.createSongs++; plan.details.push(`สร้างเพลง: ${s.title || s.id} (${s.id})`); }
  }
  if (payload.settings && typeof payload.settings === "object") {
    for (const k of Object.keys(payload.settings)) {
      plan.settingsDocs++;
      plan.details.push(`เขียนทับ settings/${k}`);
    }
  }
  return { ok: true, plan };
}

export async function applyImport(payload) {
  const v = validateBackupPayload(payload);
  if (!v.ok) return { ok: false, errors: v.errors };
  const songs = Array.isArray(payload.songs) ? payload.songs : [];
  let songsWritten = 0;
  for (const raw of songs) {
    const id = raw.id;
    const { id: _id, ...data } = raw;
    const normalized = normalizeSong(data, id);
    // preserve fields but don't allow undefined
    const clean = stripUndefinedDeep({ ...data });
    // ensure required schema shape exists
    const merged = stripUndefinedDeep({
      ...normalizeSong({}),
      ...clean,
      title: normalized.title,
      artist: normalized.artist,
      audioPath: normalized.audioPath,
      lyrics: normalized.lyrics,
      hasMv: normalized.hasMv !== false,
      timestamps: Array.isArray(normalized.timestamps) ? normalized.timestamps : [],
      singers: Array.isArray(normalized.singers) ? normalized.singers : [],
      overlapEnds: Array.isArray(normalized.overlapEnds) ? normalized.overlapEnds : [],
      covers: Array.isArray(normalized.covers) ? normalized.covers : [],
      plays: typeof normalized.plays === "number" ? normalized.plays : 0,
      seconds: typeof normalized.seconds === "number" ? normalized.seconds : 0,
      createdAt: normalized.createdAt ?? Date.now()
    });
    if (id) {
      await setDoc(doc(db, "songs", id), merged, { merge: false });
    } else {
      const ref = doc(collection(db, "songs"));
      await setDoc(ref, merged, { merge: false });
    }
    songsWritten++;
  }

  let settingsWritten = 0;
  if (payload.settings && typeof payload.settings === "object") {
    for (const [k, val] of Object.entries(payload.settings)) {
      await setDoc(doc(db, "settings", k), stripUndefinedDeep(val || {}), { merge: false });
      settingsWritten++;
    }
  }
  return { ok: true, songsWritten, settingsWritten };
}

export async function backfillSongPlays() {
  // same concept as old admin tool: ensure plays/seconds exist; optionally seed from userData is intentionally NOT automatic.
  // This tool only fills missing plays/seconds to 0.
  const snap = await getDocs(collection(db, "songs"));
  let updated = 0;
  for (const d of snap.docs) {
    const data = d.data() || {};
    const patch = {};
    if (typeof data.plays !== "number") patch.plays = 0;
    if (typeof data.seconds !== "number") patch.seconds = 0;
    if (Object.keys(patch).length) {
      await updateDoc(doc(db, "songs", d.id), patch);
      updated++;
    }
  }
  return { ok: true, updated, scanned: snap.size };
}

export function downloadBackupFile(payload) {
  const name = `ultimate-jp-mix-backup-${new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')}.json`;
  downloadJson(name, payload);
}
