import { db, songsCollection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, setDoc, collection, normalizeSong, validateSong, makeSongForCreate, makeSongForUpdate, stripUndefinedDeep, uid } from "./common.js";

const HISTORY_COLLECTION = "songHistory";

function cleanForWrite(obj) {
  return stripUndefinedDeep(obj);
}

export async function listSongs() {
  const snap = await getDocs(songsCollection);
  const songs = [];
  snap.forEach(d => songs.push(normalizeSong(d.data(), d.id)));
  return songs;
}

export async function getSong(id) {
  const snap = await getDoc(doc(db, "songs", id));
  if (!snap.exists()) return null;
  return normalizeSong(snap.data(), snap.id);
}

async function snapshotHistory(songId, before, action) {
  const payload = cleanForWrite({
    songId,
    action, // update | delete | restore
    before: cleanForWrite(before),
    after: null,
    uid: uid(),
    createdAt: Date.now()
  });
  await addDoc(collection(db, HISTORY_COLLECTION), payload);
}

export async function createSong(input) {
  const candidate = makeSongForCreate(input);
  const v = validateSong(candidate);
  if (!v.ok) return { ok: false, errors: v.errors };
  const ref = await addDoc(songsCollection, cleanForWrite({
    title: candidate.title,
    artist: candidate.artist,
    audioPath: candidate.audioPath,
    hasMv: candidate.hasMv !== false,
    lyrics: candidate.lyrics,
    timestamps: candidate.timestamps || [],
    singers: candidate.singers || [],
    overlapEnds: candidate.overlapEnds || [],
    covers: candidate.covers || [],
    createdAt: candidate.createdAt || Date.now(),
    plays: typeof candidate.plays === "number" ? candidate.plays : 0,
    seconds: typeof candidate.seconds === "number" ? candidate.seconds : 0
  }));
  return { ok: true, id: ref.id };
}

export async function updateSong(id, input, options = {}) {
  const before = await getSong(id);
  if (!before) return { ok: false, errors: ["ไม่พบเพลงนี้"] };
  const candidate = makeSongForUpdate({ ...before, ...input });
  const v = validateSong({ ...candidate, plays: before.plays, seconds: before.seconds, createdAt: before.createdAt });
  if (!v.ok) return { ok: false, errors: v.errors };

  if (!options.skipHistory) {
    await snapshotHistory(id, before, options.action || "update");
  }
  // never overwrite plays/seconds
  const payload = cleanForWrite({
    title: candidate.title,
    artist: candidate.artist,
    audioPath: candidate.audioPath,
    hasMv: candidate.hasMv !== false,
    lyrics: candidate.lyrics,
    timestamps: candidate.timestamps || [],
    singers: candidate.singers || [],
    overlapEnds: candidate.overlapEnds || [],
    covers: candidate.covers || []
  });
  await updateDoc(doc(db, "songs", id), payload);
  return { ok: true };
}

export async function removeSong(id) {
  const before = await getSong(id);
  if (!before) return { ok: false, errors: ["ไม่พบเพลงนี้"] };
  await snapshotHistory(id, before, "delete");
  await deleteDoc(doc(db, "songs", id));
  return { ok: true };
}

export async function listSongHistory(songId = null, max = 50) {
  const snap = await getDocs(collection(db, HISTORY_COLLECTION));
  const items = [];
  snap.forEach(d => items.push({ id: d.id, ...d.data() }));
  let filtered = songId ? items.filter(x => x.songId === songId) : items;
  filtered.sort((a,b) => (b.createdAt || 0) - (a.createdAt || 0));
  return filtered.slice(0, max);
}

export async function restoreSongHistory(historyId) {
  const hSnap = await getDoc(doc(db, HISTORY_COLLECTION, historyId));
  if (!hSnap.exists()) return { ok: false, errors: ["ไม่พบประวัติ"] };
  const h = hSnap.data();
  const before = h.before;
  if (!before || !h.songId) return { ok: false, errors: ["ข้อมูลประวัติไม่ครบ"] };
  const songData = normalizeSong(before);
  const v = validateSong(songData);
  if (!v.ok) return { ok: false, errors: v.errors };
  const payload = cleanForWrite({
    title: songData.title,
    artist: songData.artist,
    audioPath: songData.audioPath,
    hasMv: songData.hasMv !== false,
    lyrics: songData.lyrics,
    timestamps: songData.timestamps || [],
    singers: songData.singers || [],
    overlapEnds: songData.overlapEnds || [],
    covers: songData.covers || [],
    createdAt: typeof songData.createdAt === 'number' ? songData.createdAt : Date.now(),
    plays: typeof songData.plays === 'number' ? songData.plays : 0,
    seconds: typeof songData.seconds === 'number' ? songData.seconds : 0
  });
  const current = await getSong(h.songId);
  if (current) await snapshotHistory(h.songId, current, "restore");
  await setDoc(doc(db, "songs", h.songId), payload, { merge: false });
  await updateDoc(doc(db, HISTORY_COLLECTION, historyId), { restoredAt: Date.now(), restoredBy: uid() }).catch(()=>{});
  return { ok: true, songId: h.songId };
}
