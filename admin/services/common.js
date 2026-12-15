import { db, auth, provider, songsCollection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, setDoc, collection, increment, signInWithPopup, signOut, onAuthStateChanged } from "../../shared/firebase.js";
import { isAdmin } from "../../shared/auth.js";
import { normalizeSong, validateSong, makeSongForCreate, makeSongForUpdate, stripUndefinedDeep } from "../../shared/schema.js";

export { db, auth, provider, songsCollection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, setDoc, collection, increment, signInWithPopup, signOut, onAuthStateChanged, isAdmin, normalizeSong, validateSong, makeSongForCreate, makeSongForUpdate, stripUndefinedDeep };

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function uid() {
  return (auth.currentUser && auth.currentUser.uid) || null;
}

export async function ensureAdminSession() {
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      unsub();
      if (!user) return resolve({ ok: false, reason: "no-user", user: null });
      if (!isAdmin(user)) {
        try { await signOut(auth); } catch {}
        return resolve({ ok: false, reason: "not-admin", user: null });
      }
      resolve({ ok: true, user });
    });
  });
}

export function fmtDate(ts) {
  if (!ts) return "-";
  try { return new Date(ts).toLocaleString("th-TH"); } catch { return String(ts); }
}

export function youtubeId(url) {
  if (!url) return null;
  const match = String(url).match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/);
  return (match && match[2].length === 11) ? match[2] : null;
}
