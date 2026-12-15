import { db, doc, getDoc, getDocs, setDoc, collection } from "./common.js";

export async function getSingerColors() {
  const snap = await getDoc(doc(db, "settings", "singerColors"));
  return snap.exists() ? (snap.data() || {}) : {};
}

export async function saveSingerColors(colors) {
  // colors is a plain object { name: "#hex" }
  const clean = {};
  for (const [name, color] of Object.entries(colors || {})) {
    const n = String(name || "").trim();
    const c = String(color || "").trim();
    if (!n) continue;
    clean[n] = c;
  }
  await setDoc(doc(db, "settings", "singerColors"), clean, { merge: true });
  return clean;
}

export async function getDiscordSettings() {
  const snap = await getDoc(doc(db, "settings", "discord"));
  return snap.exists() ? (snap.data() || {}) : {};
}

export async function saveDiscordSettings(data) {
  const payload = {
    clientId: String(data.clientId || "").trim(),
    downloadUrl: String(data.downloadUrl || "").trim(),
    updatedAt: Date.now()
  };
  await setDoc(doc(db, "settings", "discord"), payload, { merge: true });
  return payload;
}
