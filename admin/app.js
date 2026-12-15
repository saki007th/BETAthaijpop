import { ensureAdminSession, signInWithPopup, provider, signOut, auth, escapeHtml } from "./services/common.js";
import { renderSongsList } from "./views/songs-list.js";
import { renderSongEditor } from "./views/song-editor.js";
import { renderSyncEditor } from "./views/sync-editor/index.js";
import { renderSingerColors } from "./views/singer-colors.js";
import { renderDiscord } from "./views/discord.js";
import { renderBackup } from "./views/backup.js";

const appEl = document.getElementById('app');
let currentUser = null;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean);
  if (parts.length === 0) return { name: 'songs', params: {} };
  if (parts[0] === 'songs' && parts.length === 1) return { name: 'songs', params: {} };
  if (parts[0] === 'songs' && parts[1] === 'new') return { name: 'song-new', params: {} };
  if (parts[0] === 'songs' && parts[1]) return { name: 'song-edit', params: { id: decodeURIComponent(parts[1]) } };
  if (parts[0] === 'sync' && parts[1]) return { name: 'sync', params: { id: decodeURIComponent(parts[1]) } };
  if (parts[0] === 'singer-colors') return { name: 'singer-colors', params: {} };
  if (parts[0] === 'discord') return { name: 'discord', params: {} };
  if (parts[0] === 'backup') return { name: 'backup', params: {} };
  return { name: 'songs', params: {} };
}

function navLink(hash, label, active) {
  return `<a href="${hash}" class="${active ? 'active' : ''}">${label}</a>`;
}

function shell(contentHtml, activeName) {
  const email = currentUser?.email || '';
  appEl.innerHTML = `
  <div class="app">
    <aside class="sidebar">
      <div class="brand">Ultimate JP Mix <small>แผงจัดการแอดมิน</small></div>
      <nav class="nav">
        ${navLink('#/songs', 'จัดการเพลง', activeName.startsWith('song') || activeName === 'songs' || activeName === 'sync')}
        ${navLink('#/singer-colors', 'สีนักร้อง', activeName === 'singer-colors')}
        ${navLink('#/discord', 'ตั้งค่า Discord', activeName === 'discord')}
        ${navLink('#/backup', 'สำรอง/กู้คืน', activeName === 'backup')}
      </nav>
      <div class="side-meta">
        <div class="user">เข้าสู่ระบบเป็น<br><b>${escapeHtml(email)}</b></div>
        <button class="btn ghost" id="btnLogout" style="padding:8px 0;color:#ff9f99;">ออกจากระบบ</button>
        <div style="margin-top:8px;"><a href="../index.html" class="small">← กลับหน้าเว็บหลัก</a></div>
      </div>
    </aside>
    <main class="main" id="mainView">${contentHtml}</main>
  </div>`;
  document.getElementById('btnLogout').onclick = async () => { await signOut(auth); location.hash = '#/songs'; location.reload(); };
}

async function render() {
  const route = parseHash();
  const mainExisting = document.getElementById('mainView');
  if (mainExisting && typeof mainExisting.__syncDirty === 'function' && mainExisting.__syncDirty()) {
    const ok = confirm('มีการแก้ไขซิงค์ที่ยังไม่บันทึก ต้องการออกจากหน้านี้หรือไม่?');
    if (!ok) {
      history.pushState(null, '', '#/sync/' + encodeURIComponent(mainExisting.__syncSongId || ''));
      return;
    }
  }
  shell(`<div class="card">กำลังโหลด...</div>`, route.name);
  const main = document.getElementById('mainView');
  main.__syncSongId = route.params?.id;
  try {
    if (route.name === 'songs') return await renderSongsList(main, { route, navigate });
    if (route.name === 'song-new') return await renderSongEditor(main, { route, navigate, mode: 'create' });
    if (route.name === 'song-edit') return await renderSongEditor(main, { route, navigate, mode: 'edit', songId: route.params.id });
    if (route.name === 'sync') return await renderSyncEditor(main, { route, navigate, songId: route.params.id });
    if (route.name === 'singer-colors') return await renderSingerColors(main, { route, navigate });
    if (route.name === 'discord') return await renderDiscord(main, { route, navigate });
    if (route.name === 'backup') return await renderBackup(main, { route, navigate });
    navigate('#/songs');
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="card"><h2>เกิดข้อผิดพลาด</h2><div class="status err">${escapeHtml(e?.message || e)}</div><div class="small" style="margin-top:8px;">เปิด Console (F12) เพื่อดูรายละเอียด</div></div>`;
  }
}

export function navigate(hash) {
  const mainExisting = document.getElementById('mainView');
  if (mainExisting && typeof mainExisting.__syncDirty === 'function' && mainExisting.__syncDirty()) {
    const ok = confirm('มีการแก้ไขซิงค์ที่ยังไม่บันทึก ต้องการออกจากหน้านี้หรือไม่?');
    if (!ok) return;
  }
  if (location.hash === hash) { render(); return; }
  location.hash = hash;
}

function showBootError(err) {
  console.error('Admin boot failed:', err);
  const msg = (err && (err.message || String(err))) || 'Unknown error';
  appEl.innerHTML = `
    <div class="login-wrap card">
      <h2>โหลดแผงผู้ดูแลไม่สำเร็จ</h2>
      <div class="status err">${escapeHtml(msg)}</div>
      <div class="small" style="margin-top:10px;">
        ตรวจสอบว่าเปิดผ่านเว็บเซิร์ฟเวอร์ (ไม่ใช่ file://), ไฟล์ในโฟลเดอร์ <code>shared/</code> และ <code>admin/</code> อยู่ครบ, และอินเทอร์เน็ตเข้าถึง Firebase CDN ได้
      </div>
      <div class="row" style="margin-top:16px;">
        <button class="btn primary" onclick="location.reload()">ลองใหม่</button>
        <a class="btn" href="../index.html">กลับหน้าเว็บหลัก</a>
      </div>
    </div>`;
}

async function boot() {
  try {
    const session = await Promise.race([
      ensureAdminSession(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('หมดเวลาเชื่อมต่อระบบล็อกอิน (ตรวจอินเทอร์เน็ต/Firebase CDN)')), 15000))
    ]);

    if (session.ok) {
      currentUser = session.user;
      window.addEventListener('hashchange', render);
      await render();
      return;
    }

    appEl.innerHTML = `
      <div class="login-wrap card">
        <h2>แผงจัดการแอดมิน</h2>
        <p class="muted">ต้องเข้าสู่ระบบด้วยบัญชี Google ที่เป็นแอดมินเท่านั้น (การตรวจสิทธิ์จริงอยู่ที่ Firestore Rules)</p>
        ${session.reason === 'not-admin' ? '<div class="status err">บัญชีนี้ไม่มีสิทธิ์แอดมิน ระบบได้ออกจากระบบให้แล้ว</div>' : ''}
        <div class="row" style="margin-top:16px;">
          <button class="btn primary" id="btnLogin">เข้าสู่ระบบด้วย Google</button>
          <a class="btn" href="../index.html">กลับหน้าเว็บหลัก</a>
        </div>
        <div id="loginStatus" class="status"></div>
      </div>`;
    document.getElementById('btnLogin').onclick = async () => {
      const st = document.getElementById('loginStatus');
      st.textContent = 'กำลังเข้าสู่ระบบ...';
      try {
        await signInWithPopup(auth, provider);
        location.reload();
      } catch (e) {
        console.error(e);
        st.className = 'status err';
        st.textContent = 'เข้าสู่ระบบไม่สำเร็จ: ' + (e?.message || e);
      }
    };
  } catch (e) {
    showBootError(e);
  }
}

boot();
