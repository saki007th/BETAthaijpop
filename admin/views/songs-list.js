import { listSongs, removeSong, listSongHistory, restoreSongHistory } from "../services/songs.js";
import { escapeHtml, fmtDate } from "../services/common.js";
import { parseLyrics } from "../../shared/lyrics.js";

function hasSync(song) {
  const ts = song.timestamps || [];
  return ts.some(t => typeof t === 'number');
}

export async function renderSongsList(main) {
  main.innerHTML = `
    <div class="topbar">
      <div>
        <h1>จัดการเพลง</h1>
        <div class="muted">ค้นหา แก้ ลบ ซิงค์ และกู้คืนเพลง (ผ่าน service กลาง)</div>
      </div>
      <div class="row">
        <a class="btn primary" href="#/songs/new">+ เพิ่มเพลง</a>
      </div>
    </div>
    <div class="card">
      <div class="row spread" style="margin-bottom:12px;">
        <input id="q" type="text" placeholder="ค้นหาชื่อเพลง/ศิลปิน..." style="max-width:320px;">
        <div class="row">
          <select id="filterSync" style="width:auto;">
            <option value="all">ทั้งหมด</option>
            <option value="synced">ซิงค์แล้ว</option>
            <option value="unsynced">ยังไม่ซิงค์</option>
            <option value="hascover">มี Cover</option>
          </select>
          <select id="sortBy" style="width:auto;">
            <option value="newest">เพิ่มล่าสุด</option>
            <option value="oldest">เก่าสุด</option>
            <option value="title">ชื่อเพลง</option>
            <option value="artist">ศิลปิน</option>
          </select>
        </div>
      </div>
      <div id="songsStatus" class="status"></div>
      <div class="table-wrap"><table>
        <thead><tr>
          <th>เพลง</th><th>ศิลปิน</th><th>สถานะ</th><th>อัปเดต/สร้าง</th><th>จัดการ</th>
        </tr></thead>
        <tbody id="songsTbody"><tr><td colspan="5" class="muted">กำลังโหลด...</td></tr></tbody>
      </table></div>
    </div>

    <div class="card" style="margin-top:16px;">
      <div class="row spread">
        <h3 class="section-title" style="margin:0;">ประวัติแก้ไข/ลบล่าสุด (กู้คืนได้)</h3>
        <button class="btn" id="btnRefreshHistory">รีเฟรชประวัติ</button>
      </div>
      <div id="historyStatus" class="status"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>เวลา</th><th>การทำงาน</th><th>เพลง</th><th></th></tr></thead>
        <tbody id="historyTbody"><tr><td colspan="4" class="muted">กำลังโหลด...</td></tr></tbody>
      </table></div>
    </div>
  `;

  const tbody = main.querySelector('#songsTbody');
  const status = main.querySelector('#songsStatus');
  const q = main.querySelector('#q');
  const filterSync = main.querySelector('#filterSync');
  const sortBy = main.querySelector('#sortBy');
  let songs = [];

  function renderRows() {
    const term = q.value.trim().toLowerCase();
    let rows = songs.filter(s => {
      const hay = `${s.title} ${s.artist}`.toLowerCase();
      if (term && !hay.includes(term)) return false;
      if (filterSync.value === 'synced' && !hasSync(s)) return false;
      if (filterSync.value === 'unsynced' && hasSync(s)) return false;
      if (filterSync.value === 'hascover' && !(s.covers && s.covers.length)) return false;
      return true;
    });
    rows.sort((a,b) => {
      if (sortBy.value === 'title') return (a.title||'').localeCompare(b.title||'','th');
      if (sortBy.value === 'artist') return (a.artist||'').localeCompare(b.artist||'','th');
      if (sortBy.value === 'oldest') return (a.createdAt||0) - (b.createdAt||0);
      return (b.createdAt||0) - (a.createdAt||0);
    });
    if (!rows.length) { tbody.innerHTML = `<tr><td colspan="5" class="muted">ไม่พบเพลง</td></tr>`; return; }
    tbody.innerHTML = rows.map(s => {
      const blocks = parseLyrics(s.lyrics || '').length;
      const synced = hasSync(s);
      const coverCount = (s.covers||[]).length;
      const pills = [
        synced ? `<span class="pill ok">ซิงค์แล้ว</span>` : `<span class="pill warn">ยังไม่ซิงค์</span>`,
        coverCount ? `<span class="pill">Cover ${coverCount}</span>` : '',
        `<span class="pill">${blocks} บล็อก</span>`
      ].filter(Boolean).join(' ');
      return `<tr>
        <td><div style="font-weight:600;">${escapeHtml(s.title||'-')}</div><div class="small">${escapeHtml(s.id)}</div></td>
        <td>${escapeHtml(s.artist||'-')}</td>
        <td>${pills}</td>
        <td class="small">${fmtDate(s.createdAt)}</td>
        <td><div class="list-actions">
          <a class="btn" href="#/songs/${encodeURIComponent(s.id)}">แก้ไข</a>
          <a class="btn" href="#/sync/${encodeURIComponent(s.id)}">ซิงค์</a>
          <button class="btn danger" data-del="${escapeHtml(s.id)}">ลบ</button>
        </div></td>
      </tr>`;
    }).join('');

    tbody.querySelectorAll('[data-del]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-del');
        const song = songs.find(x => x.id === id);
        if (!confirm(`ลบเพลง "${song?.title || id}" ?\n\nระบบจะเก็บ snapshot ใน songHistory ก่อนลบ เพื่อกู้คืนได้`)) return;
        btn.disabled = true;
        status.className = 'status'; status.textContent = 'กำลังลบ...';
        const res = await removeSong(id);
        if (!res.ok) { status.className='status err'; status.textContent = 'ลบไม่สำเร็จ: ' + (res.errors||[]).join(', '); btn.disabled=false; return; }
        status.className='status ok'; status.textContent = 'ลบเพลงแล้ว (กู้คืนได้จากประวัติด้านล่าง)';
        await load();
        await loadHistory();
      };
    });
  }

  async function load() {
    status.className='status'; status.textContent = 'กำลังโหลดเพลง...';
    try {
      songs = await listSongs();
      status.textContent = `พบ ${songs.length} เพลง`;
      renderRows();
    } catch (e) {
      console.error(e);
      status.className='status err'; status.textContent = 'โหลดเพลงไม่สำเร็จ: ' + (e?.message || e);
      tbody.innerHTML = `<tr><td colspan="5" class="status err">โหลดไม่สำเร็จ</td></tr>`;
    }
  }

  async function loadHistory() {
    const hStatus = main.querySelector('#historyStatus');
    const hBody = main.querySelector('#historyTbody');
    hStatus.className='status'; hStatus.textContent = 'กำลังโหลดประวัติ...';
    try {
      const items = await listSongHistory(null, 30);
      hStatus.textContent = `${items.length} รายการล่าสุด`;
      if (!items.length) { hBody.innerHTML = `<tr><td colspan="4" class="muted">ยังไม่มีประวัติ</td></tr>`; return; }
      hBody.innerHTML = items.map(h => `
        <tr>
          <td class="small">${fmtDate(h.createdAt)}</td>
          <td><span class="pill ${h.action==='delete'?'bad':(h.action==='restore'?'warn':'')}">${escapeHtml(h.action||'-')}</span></td>
          <td><div>${escapeHtml(h.before?.title || h.songId || '-')}</div><div class="small">${escapeHtml(h.songId||'')}</div></td>
          <td>${h.action !== 'restore' ? `<button class="btn" data-restore="${escapeHtml(h.id)}">กู้คืน</button>` : `<span class="small">กู้คืนแล้ว</span>`}</td>
        </tr>`).join('');
      hBody.querySelectorAll('[data-restore]').forEach(btn => {
        btn.onclick = async () => {
          if (!confirm('กู้คืนเพลงจากประวัตินี้? (ระบบจะ snapshot สถานะปัจจุบันก่อนกู้คืน)')) return;
          btn.disabled = true;
          hStatus.textContent = 'กำลังกู้คืน...';
          const res = await restoreSongHistory(btn.getAttribute('data-restore'));
          if (!res.ok) { hStatus.className='status err'; hStatus.textContent = 'กู้คืนไม่สำเร็จ: ' + (res.errors||[]).join(', '); btn.disabled=false; return; }
          hStatus.className='status ok'; hStatus.textContent = 'กู้คืนเพลงแล้ว';
          await load(); await loadHistory();
        };
      });
    } catch (e) {
      console.error(e);
      hStatus.className='status err'; hStatus.textContent = 'โหลดประวัติไม่สำเร็จ (ถ้าเพิ่งสร้าง collection อาจยังไม่มีข้อมูล / ตรวจ rules): ' + (e?.message||e);
      hBody.innerHTML = `<tr><td colspan="4" class="muted">-</td></tr>`;
    }
  }

  q.oninput = renderRows;
  filterSync.onchange = renderRows;
  sortBy.onchange = renderRows;
  main.querySelector('#btnRefreshHistory').onclick = loadHistory;

  await load();
  await loadHistory();
}
