import { getSong, updateSong } from "../../services/songs.js";
import { db, doc, getDoc, escapeHtml, youtubeId } from "../../services/common.js";
import { parseLyrics } from "../../../shared/lyrics.js";

const OFFSET_KEY = "admin_audio_offset"; // keep same key as old player

function clampTime(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 1000) / 1000;
}

function ensureLen(arr, len, fill) {
  const out = Array.isArray(arr) ? arr.slice(0, len) : [];
  while (out.length < len) out.push(fill);
  return out;
}

function normalizeSyncArrays(blockCount, timestamps, singers, overlapEnds) {
  const ts = ensureLen(timestamps, blockCount, null).map(v => (typeof v === 'number' && Number.isFinite(v) ? v : null));
  const sg = ensureLen(singers, blockCount, "").map(v => (v == null ? "" : String(v)));
  const oe = ensureLen(overlapEnds, blockCount, null).map(v => (typeof v === 'number' && Number.isFinite(v) ? v : null));
  // validate overlap end > start
  for (let i=0;i<blockCount;i++) {
    if (oe[i] != null && ts[i] != null && oe[i] <= ts[i]) oe[i] = null;
  }
  return { timestamps: ts, singers: sg, overlapEnds: oe };
}

function stripUndefinedDeep(value) {
  if (Array.isArray(value)) return value.map(stripUndefinedDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k,v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out;
  }
  return value;
}

async function loadSingerColors() {
  try {
    const snap = await getDoc(doc(db, 'settings', 'singerColors'));
    return snap.exists() ? (snap.data() || {}) : {};
  } catch (e) {
    console.warn('loadSingerColors failed', e);
    return {};
  }
}

function loadYouTubeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (window.__ytApiPromise) return window.__ytApiPromise;
  window.__ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function() {
      if (typeof prev === 'function') try { prev(); } catch {}
      resolve();
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  });
  return window.__ytApiPromise;
}

export async function renderSyncEditor(main, { songId }) {
  let song = await getSong(songId);
  if (!song) {
    main.innerHTML = `<div class="card"><div class="status err">ไม่พบเพลง</div><a class="btn" href="#/songs">กลับ</a></div>`;
    return;
  }
  const singerColors = await loadSingerColors();

  let coverIndex = -1; // -1 = original
  let blocks = parseLyrics(song.lyrics || '');
  let currentIndex = -1;
  let activeTarget = getTarget(song, coverIndex);
  let sync = normalizeSyncArrays(blocks.length, activeTarget.timestamps, activeTarget.singers, activeTarget.overlapEnds);
  let dirty = false;
  let autosaveTimer = null;
  let player = null;
  let playerReady = false;
  let pendingVideoId = null;
  let destroyed = false;
  let currentTimeSec = 0;
  let playing = false;
  let tickTimer = null;

  function getTarget(s, idx) {
    if (idx >= 0 && s.covers && s.covers[idx]) return s.covers[idx];
    return s;
  }
  function getAudioPath(s, idx) {
    if (idx >= 0 && s.covers && s.covers[idx] && s.covers[idx].audioPath) return s.covers[idx].audioPath;
    return s.audioPath;
  }
  function setDirty(v) { dirty = v; const el = main.querySelector('#dirtyState'); if (el) el.textContent = v ? 'มีการแก้ไขยังไม่บันทึก' : 'บันทึกแล้ว'; if (el) el.className = 'small ' + (v ? 'status err' : 'status ok'); }
  function status(msg, cls='') { const el = main.querySelector('#saveStatus'); if (el) { el.className = 'status ' + cls; el.textContent = msg; } }
  function getOffsetMs() { return parseInt(localStorage.getItem(OFFSET_KEY) || '0', 10) || 0; }
  function setOffsetMs(ms) { localStorage.setItem(OFFSET_KEY, String(Math.max(0, Math.round(ms)))); const inp = main.querySelector('#offsetMs'); if (inp) inp.value = String(getOffsetMs()); }

  main.innerHTML = `
    <div class="topbar">
      <div>
        <h1>ซิงค์เนื้อเพลง</h1>
        <div class="muted">${escapeHtml(song.title || songId)} ${song.artist ? '— ' + escapeHtml(song.artist) : ''}</div>
      </div>
      <div class="row">
        <a class="btn" href="#/songs/${encodeURIComponent(songId)}">แก้ไขเพลง</a>
        <a class="btn" href="#/songs">กลับรายการ</a>
      </div>
    </div>

    <div class="grid cols-2">
      <div class="card">
        <div class="row spread" style="margin-bottom:10px;">
          <div>
            <label style="margin:0 0 6px 0;">เวอร์ชันที่ซิงค์</label>
            <select id="versionSelect" style="min-width:220px;"></select>
          </div>
          <div>
            <label style="margin:0 0 6px 0;">Audio offset (ms)</label>
            <div class="row">
              <input id="offsetMs" type="number" min="0" step="10" value="${getOffsetMs()}" style="width:110px;">
              <button class="btn" id="btnCalibrate" type="button">วัด latency</button>
            </div>
          </div>
        </div>

        <div id="nowPlaying" class="row" style="gap:10px;margin-bottom:8px;">
          <span class="small">ยังไม่มีเวลาซิงค์</span>
        </div>
        <div class="preview" id="ytWrap" style="aspect-ratio:16/9;"><div id="ytPlayerAdmin"></div></div>
        <div class="small" style="margin-top:8px;">แบบเดียวกับระบบเก่า: <kbd>Space</kbd>/<kbd>→</kbd>/<kbd>↓</kbd> = ไปท่อนถัดไปแล้วจับเวลาท่อนนั้น + บันทึกทันที, <kbd>←</kbd>/<kbd>↑</kbd>/<kbd>Backspace</kbd> = ล้างเวลาท่อนปัจจุบัน + ย้อน</div>

        <div class="row" style="margin-top:12px;">
          <button class="btn" id="btnPrev" type="button">ย้อน</button>
          <button class="btn primary" id="btnCapture" type="button">จับเวลา (Space)</button>
          <button class="btn" id="btnNext" type="button">ถัดไป + จับเวลา</button>
          <button class="btn" id="btnPlayPause" type="button">เล่น/พัก</button>
          <button class="btn" id="btnSeekBack" type="button">-2วิ</button>
          <button class="btn" id="btnSeekFwd" type="button">+2วิ</button>
        </div>

        <hr class="sep">
        <div class="row spread">
          <div>
            <div id="dirtyState" class="small">บันทึกแล้ว</div>
            <div id="saveStatus" class="status"></div>
          </div>
          <div class="row">
            <button class="btn danger" id="btnClearTimes" type="button">ล้างเวลาซิงค์</button>
            <button class="btn primary" id="btnSave" type="button">บันทึก</button>
          </div>
        </div>
        <div class="notice" id="lenWarn" style="display:none;"></div>
      </div>

      <div class="card">
        <div class="row spread">
          <h3 class="section-title" style="margin:0;">ท่อนเนื้อเพลง (<span id="blockCount">${blocks.length}</span> ท่อน)</h3>
          <div class="small">คลิกท่อนเพื่อเลือก • แก้เวลา/นักร้องได้</div>
        </div>
        <div id="linesList" style="margin-top:10px; max-height:72vh; overflow:auto;"></div>
        <div class="row" style="margin-top:10px;">
          <button class="btn" id="btnAddLine" type="button">+ เพิ่มท่อนท้ายสุด</button>
          <span class="small">แต่ละท่อนแก้เนื้อเพลงได้ • ↑↓ เลื่อนลำดับ • ลบ/เพิ่มหลังท่อนได้ • เวลาซิงค์จะย้ายตามท่อนเสมอ</span>
        </div>
      </div>
    </div>
  `;

  const versionSelect = main.querySelector('#versionSelect');
  function renderVersionOptions() {
    const opts = [`<option value="-1">Original — ${escapeHtml(song.artist || 'ไม่มีศิลปิน')}</option>`];
    (song.covers || []).forEach((c, i) => {
      opts.push(`<option value="${i}">Cover ${i+1} — ${escapeHtml(c.coverArtist || c.audioPath || 'ไม่ระบุ')}</option>`);
    });
    versionSelect.innerHTML = opts.join('');
    versionSelect.value = String(coverIndex);
  }

  function selectedSingerNames() {
    const set = new Set();
    Object.keys(singerColors || {}).forEach(n => set.add(n));
    // collect from song
    (song.singers || []).forEach(s => String(s||'').split(',').forEach(x => { const t=x.trim(); if(t) set.add(t); }));
    (song.covers||[]).forEach(c => (c.singers||[]).forEach(s => String(s||'').split(',').forEach(x=>{const t=x.trim(); if(t) set.add(t);})));
    (song.artist||'').split(',').forEach(x => { const t=x.trim(); if(t) set.add(t); });
    return Array.from(set).filter(Boolean).sort((a,b)=>a.localeCompare(b,'th'));
  }

  function lineLabel(i) {
    const block = blocks[i] ?? '';
    const lines = String(block).replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n').filter(l=>l.trim()!=='');
    return lines[0] || (String(block).trim() === '[ดนตรี]' ? '[ดนตรี]' : '(ว่าง)');
  }

  function serializeBlocks() {
    song.lyrics = blocks.join('\n\n');
    return song.lyrics;
  }

  function reorderBlock(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    [sync.timestamps[i], sync.timestamps[j]] = [sync.timestamps[j], sync.timestamps[i]];
    [sync.singers[i], sync.singers[j]] = [sync.singers[j], sync.singers[i]];
    [sync.overlapEnds[i], sync.overlapEnds[j]] = [sync.overlapEnds[j], sync.overlapEnds[i]];
    currentIndex = j;
    serializeBlocks();
    markDirtyAndSchedule();
    renderLines();
    scrollCurrentIntoView();
  }

  function deleteBlock(i) {
    if (blocks.length <= 1) { status('ต้องมีอย่างน้อย 1 ท่อน', 'err'); return; }
    if (!confirm(`ลบท่อนที่ ${i + 1} (${lineLabel(i)})? เวลาซิงค์ของท่อนนี้จะถูกลบด้วย`)) return;
    blocks.splice(i, 1);
    sync.timestamps.splice(i, 1);
    sync.singers.splice(i, 1);
    sync.overlapEnds.splice(i, 1);
    serializeBlocks();
    if (currentIndex >= i) currentIndex = Math.max(0, currentIndex - 1);
    currentIndex = Math.min(currentIndex, blocks.length - 1);
    markDirtyAndSchedule();
    renderLines();
  }

  function insertBlock(afterIndex, text) {
    const idx = Math.max(0, Math.min(blocks.length, afterIndex + 1));
    blocks.splice(idx, 0, text || '');
    sync.timestamps.splice(idx, 0, null);
    sync.singers.splice(idx, 0, '');
    sync.overlapEnds.splice(idx, 0, null);
    serializeBlocks();
    currentIndex = idx;
    markDirtyAndSchedule();
    renderLines();
    scrollCurrentIntoView();
    const ta = main.querySelector(`[data-lyrics="${idx}"]`);
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }

  // เหมือน js/player.js เดิม: หาเวลาเริ่มของท่อนถัดไปที่มีข้อมูล
  function nextTimestampAt(ts, index) {
    if (!Array.isArray(ts)) return null;
    for (let j = index + 1; j < ts.length; j++) {
      if (ts[j] != null) return ts[j];
    }
    return null;
  }

  function setOverlapEnd(i, value) {
    sync.overlapEnds[i] = (typeof value === 'number' && Number.isFinite(value)) ? clampTime(value) : null;
    saveNow(); // แบบเดิม: บันทึกทุกครั้งที่ตั้ง/ล้าง overlap
  }

  function updateOverlapHint(i) {
    const hint = main.querySelector(`[data-overlap-hint="${i}"]`);
    if (!hint) return;
    const end = sync.overlapEnds[i];
    const nextStart = nextTimestampAt(sync.timestamps, i);
    if (typeof end === 'number' && Number.isFinite(end) && typeof nextStart === 'number') {
      const diff = end - nextStart;
      hint.textContent = diff > 0.05
        ? `ทับท่อนถัดไป +${diff.toFixed(1)} วิ`
        : `จบก่อนท่อนถัดไป ${Math.abs(diff).toFixed(1)} วิ`;
      hint.style.color = diff > 0.05 ? '#ff9f0a' : 'var(--muted)';
    } else if (typeof end === 'number' && Number.isFinite(end)) {
      hint.textContent = 'กำหนดเวลาจบเอง';
      hint.style.color = 'var(--muted)';
    } else {
      hint.textContent = '';
    }
  }

  function renderLines() {
    const singerNames = selectedSingerNames();
    const list = main.querySelector('#linesList');
    list.innerHTML = blocks.map((block, i) => {
      const t = sync.timestamps[i];
      const s = sync.singers[i] || '';
      const oe = sync.overlapEnds[i];
      const isCurrent = i === currentIndex;
      const color = singerColors[s] || (s.includes(',') ? null : null);
      return `
      <div class="sync-line ${isCurrent ? 'active' : ''}" data-i="${i}" style="padding:10px;border:1px solid ${isCurrent?'rgba(10,132,255,.7)':'var(--line)'};border-radius:10px;margin-bottom:8px;background:${isCurrent?'rgba(10,132,255,.08)':'rgba(255,255,255,.02)'};">
        <div class="row spread" style="align-items:flex-start;">
          <div style="flex:1;min-width:0;">
            <div class="row spread" style="margin-bottom:4px;">
              <div class="row" style="gap:6px;">
                <div class="small" style="color:${isCurrent?'#9fd0ff':'var(--muted)'};">#${i+1}</div>
                <span data-playing-tag class="badge" style="display:none;background:rgba(52,199,89,.15);color:#7ee28f;border:1px solid rgba(52,199,89,.35);">กำลังเล่น</span>
                ${isCurrent ? '<span class="badge" style="background:rgba(10,132,255,.15);color:#9fd0ff;border:1px solid rgba(10,132,255,.35);">เลือกไว้เพื่อจับเวลา</span>' : ''}
              </div>
              <div class="row" style="gap:4px;">
                <button class="btn" type="button" data-move="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="เลื่อนท่อนขึ้น">↑</button>
                <button class="btn" type="button" data-move="${i}" data-dir="1" ${i === blocks.length - 1 ? 'disabled' : ''} title="เลื่อนท่อนลง">↓</button>
                <button class="btn" type="button" data-add-after="${i}" title="เพิ่มท่อนใหม่หลังท่อนนี้">+ หลัง</button>
                <button class="btn danger" type="button" data-del-block="${i}" title="ลบท่อนนี้">ลบ</button>
              </div>
            </div>
            <label class="small" style="margin:0 0 4px;">เนื้อเพลงท่อนนี้ (แก้ไขได้)</label>
            <textarea data-lyrics="${i}" rows="3" style="width:100%;resize:vertical;">${escapeHtml(block)}</textarea>
            <div class="small" data-preview="${i}" style="margin-top:4px;color:var(--muted);">บรรทัดแรก: ${escapeHtml(lineLabel(i))}</div>
          </div>
          <div style="width:290px;max-width:100%;">
            <label class="small" style="margin:0 0 4px;">เวลาเริ่ม (วินาที)</label>
            <input type="number" step="0.1" min="0" data-time="${i}" value="${t == null ? '' : Number(t).toFixed(1)}" placeholder="ยังไม่ซิงค์">
            <label class="small" style="margin:8px 0 4px;">นักร้อง (ท่อนนี้)</label>
            <div class="row" style="gap:6px;">
              <input type="text" data-singer="${i}" value="${escapeHtml(s)}" placeholder="เช่น Miku" list="singerNamesDatalist" style="flex:1;">
              <span title="สี" style="width:18px;height:18px;border-radius:50%;background:${escapeHtml(color || '#555')};display:inline-block;border:1px solid var(--line);"></span>
            </div>
            <label class="row small" style="margin:8px 0 4px;align-items:center;gap:6px;">
              <input type="checkbox" data-overlap-enabled="${i}" ${oe == null ? '' : 'checked'} style="width:auto;">
              ท่อนนี้ร้องเยื้องกับท่อนถัดไป
            </label>
            <div class="row" style="gap:6px;">
              <input type="number" step="0.1" min="0" data-overlap="${i}" value="${oe == null ? '' : Number(oe).toFixed(1)}" ${oe == null ? 'disabled' : ''} placeholder="เวลาจบ (วินาที)">
              <button class="btn" type="button" data-overlap-now="${i}" ${oe == null ? 'disabled' : ''}>ใช้เวลาปัจจุบัน</button>
            </div>
            <div class="small" data-overlap-hint="${i}" style="margin-top:2px;color:var(--muted);"></div>
          </div>
        </div>
      </div>`;
    }).join('');

    // datalist
    let dl = main.querySelector('#singerNamesDatalist');
    if (!dl) { dl = document.createElement('datalist'); dl.id='singerNamesDatalist'; main.appendChild(dl); }
    dl.innerHTML = singerNames.map(n => `<option value="${escapeHtml(n)}"></option>`).join('');

    list.querySelectorAll('[data-i]').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('input,textarea,select,button,details,summary,a')) return;
        currentIndex = Number(el.getAttribute('data-i'));
        const seeked = seekToBlock(currentIndex);
        renderLines();
        scrollCurrentIntoView();
        if (!seeked && sync.timestamps[currentIndex] == null) status('ท่อนนี้ยังไม่มีเวลาซิงค์', '');
      });
    });
    list.querySelectorAll('[data-time]').forEach(inp => inp.onchange = () => {
      const i = Number(inp.dataset.time); const v = inp.value.trim();
      sync.timestamps[i] = v === '' ? null : clampTime(v);
      markDirtyAndSchedule();
      renderLines();
    });
    list.querySelectorAll('[data-singer]').forEach(inp => inp.onchange = () => {
      const i = Number(inp.dataset.singer);
      sync.singers[i] = inp.value;
      markDirtyAndSchedule();
      renderLines();
    });
    list.querySelectorAll('[data-overlap-enabled]').forEach(chk => chk.onchange = () => {
      const i = Number(chk.dataset.overlapEnabled);
      const start = sync.timestamps[i];
      if (chk.checked && (start == null || !Number.isFinite(start))) {
        chk.checked = false;
        alert('ต้องมีเวลาเริ่มท่อนนี้ก่อน จึงจะกำหนดเวลาจบได้');
        return;
      }
      const endInput = list.querySelector(`[data-overlap="${i}"]`);
      const nowBtn = list.querySelector(`[data-overlap-now="${i}"]`);
      if (chk.checked) {
        const nextStart = nextTimestampAt(sync.timestamps, i);
        const defaultEnd = nextStart != null ? nextStart + 1 : start + 3;
        const val = Math.max(start + 0.1, defaultEnd);
        if (endInput) { endInput.disabled = false; endInput.value = val.toFixed(1); }
        if (nowBtn) nowBtn.disabled = false;
        setOverlapEnd(i, val);
      } else {
        if (endInput) { endInput.value = ''; endInput.disabled = true; }
        if (nowBtn) nowBtn.disabled = true;
        setOverlapEnd(i, null);
      }
      updateOverlapHint(i);
    });
    list.querySelectorAll('[data-overlap]').forEach(inp => inp.onchange = () => {
      const i = Number(inp.dataset.overlap);
      const val = parseFloat(inp.value);
      const start = sync.timestamps[i];
      if (!Number.isFinite(val) || start == null || val <= start) {
        const prevVal = sync.overlapEnds[i];
        if (prevVal != null && Number.isFinite(prevVal)) inp.value = Number(prevVal).toFixed(1);
        else {
          inp.value = '';
          inp.disabled = true;
          const chk = list.querySelector(`[data-overlap-enabled="${i}"]`);
          if (chk) chk.checked = false;
          const nb = list.querySelector(`[data-overlap-now="${i}"]`);
          if (nb) nb.disabled = true;
        }
        alert('เวลาจบต้องมากกว่าเวลาเริ่มของท่อนนี้');
        updateOverlapHint(i);
        return;
      }
      const chk = list.querySelector(`[data-overlap-enabled="${i}"]`);
      if (chk) chk.checked = true;
      setOverlapEnd(i, val);
      updateOverlapHint(i);
    });
    list.querySelectorAll('[data-overlap-now]').forEach(btn => btn.onclick = () => {
      const i = Number(btn.dataset.overlapNow);
      const now = getPlaybackTime();
      const start = sync.timestamps[i];
      if (now == null) { alert('ยังอ่านเวลาจากเครื่องเล่นไม่ได้'); return; }
      if (start == null || now <= start) { alert('เวลาปัจจุบันยังไม่ถึงเวลาเริ่มท่อนนี้'); return; }
      const chk = list.querySelector(`[data-overlap-enabled="${i}"]`);
      if (chk) chk.checked = true;
      const endInput = list.querySelector(`[data-overlap="${i}"]`);
      if (endInput) { endInput.disabled = false; endInput.value = now.toFixed(1); }
      btn.disabled = false;
      setOverlapEnd(i, now);
      updateOverlapHint(i);
    });
    list.querySelectorAll('[data-lyrics]').forEach(ta => {
      ta.oninput = () => {
        const i = Number(ta.dataset.lyrics);
        blocks[i] = ta.value;
        serializeBlocks();
        markDirtyAndSchedule();
        const pv = list.querySelector(`[data-preview="${i}"]`);
        if (pv) pv.textContent = 'บรรทัดแรก: ' + lineLabel(i);
      };
    });
    list.querySelectorAll('[data-move]').forEach(btn => btn.onclick = () => reorderBlock(Number(btn.dataset.move), Number(btn.dataset.dir)));
    list.querySelectorAll('[data-del-block]').forEach(btn => btn.onclick = () => deleteBlock(Number(btn.dataset.delBlock)));
    list.querySelectorAll('[data-add-after]').forEach(btn => btn.onclick = () => {
      const text = prompt('ข้อความท่อนใหม่ (เว้นว่างได้):', '');
      if (text === null) return;
      insertBlock(Number(btn.dataset.addAfter), text.replace(/\r\n/g,'\n').replace(/\r/g,'\n'));
    });
    blocks.forEach((_, i) => updateOverlapHint(i));
    updateNowPlaying();
  }

  function seekToBlock(i) {
    const t = sync.timestamps[i];
    if (typeof t !== 'number' || !Number.isFinite(t)) return false;
    if (!player || typeof player.seekTo !== 'function') return false;
    // timestamps ในระบบเป็นเวลาหลังหัก offset จึงบวกกลับก่อนสั่ง YouTube
    const raw = Math.max(0, t + (getOffsetMs() / 1000));
    try {
      player.seekTo(raw, true);
      updateNowPlaying();
      return true;
    } catch (e) {
      console.error('seek to block failed', e);
      return false;
    }
  }

  function scrollCurrentIntoView() {
    const el = main.querySelector(`.sync-line[data-i="${currentIndex}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  function markDirtyAndSchedule() {
    setDirty(true);
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { doSave(true).catch(console.error); }, 2500);
  }

  function ensureSyncLength() {
    blocks = parseLyrics(song.lyrics || '');
    sync = normalizeSyncArrays(blocks.length, sync.timestamps, sync.singers, sync.overlapEnds);
    main.querySelector('#blockCount').textContent = String(blocks.length);
  }

  function getCurrentTimeSafe() {
    if (!player || typeof player.getCurrentTime !== 'function') return null;
    try {
      const t = player.getCurrentTime();
      if (Number.isFinite(t)) currentTimeSec = Math.max(0, t);
      return currentTimeSec;
    } catch { return null; }
  }

  function getPlaybackTime() {
    const t = getCurrentTimeSafe();
    if (t == null) return currentTimeSec;
    return Math.max(0, t - (getOffsetMs() / 1000));
  }

  function computePlayingIndex() {
    if (!sync.timestamps.length) return -1;
    const t = getPlaybackTime();
    let idx = -1;
    for (let i = 0; i < sync.timestamps.length; i++) {
      const s = sync.timestamps[i];
      if (typeof s !== 'number' || !Number.isFinite(s)) continue;
      const end = (typeof sync.overlapEnds[i] === 'number' && sync.overlapEnds[i] > s)
        ? sync.overlapEnds[i]
        : (sync.timestamps[i + 1] ?? Infinity);
      if (t >= s && (t < end || i === sync.timestamps.length - 1)) idx = i;
      else if (t < s) break;
    }
    return idx;
  }

  function fmtTime(t) {
    if (!Number.isFinite(t)) return '--:--';
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function updateNowPlaying() {
    if (destroyed) return;
    const t = getPlaybackTime();
    const idx = computePlayingIndex();
    const bar = main.querySelector('#nowPlaying');
    if (bar) {
      const label = idx >= 0
        ? `กำลังเล่น: ท่อน ${idx + 1}/${blocks.length} — ${lineLabel(idx)}`
        : (sync.timestamps.some(x => typeof x === 'number') ? 'กำลังเล่น: ก่อนท่อนแรก' : 'ยังไม่มีเวลาซิงค์');
      bar.innerHTML = `
        <span class="badge">${escapeHtml(label)}</span>
        <span class="small">เวลา ${fmtTime(t)}</span>
        ${idx >= 0 && typeof sync.timestamps[idx] === 'number' ? `<span class="small">เริ่ม ${fmtTime(sync.timestamps[idx])}</span>` : ''}
        <span class="small" style="margin-left:auto;color:var(--muted);">ท่อนที่เลือกเพื่อจับเวลา: #${currentIndex >= 0 ? currentIndex + 1 : '-'}</span>
      `;
    }
    // แสดง marker ท่อนที่กำลังเล่น โดยไม่ขยับ currentIndex (ตัวเลือกสำหรับจับเวลา)
    main.querySelectorAll('.sync-line').forEach(el => {
      const i = Number(el.dataset.i);
      const isP = i === idx;
      el.style.boxShadow = isP ? 'inset 4px 0 0 #34c759' : '';
      const tag = el.querySelector('[data-playing-tag]');
      if (tag) tag.style.display = isP ? 'inline-flex' : 'none';
    });
  }

  function saveNow() {
    clearTimeout(autosaveTimer);
    doSave(true).catch(err => {
      console.error('sync save failed', err);
      status('บันทึกไม่สำเร็จ: ' + (err?.message || err), 'err');
    });
  }

  // แบบเดียวกับระบบเก่า (window.nextLyric): เลื่อนไปท่อนถัดไปก่อน แล้วจับเวลาใส่ท่อนนั้น + บันทึกทันที
  function captureCurrent() {
    if (!blocks.length) return;
    const next = currentIndex + 1;
    if (next >= blocks.length) { status('ถึงท่อนสุดท้ายแล้ว', 'err'); return; }
    const t = getCurrentTimeSafe();
    if (t == null) { status('ยังอ่านเวลาจาก YouTube ไม่ได้', 'err'); return; }
    currentIndex = next;
    const adjusted = Math.max(0, t - (getOffsetMs()/1000));
    sync.timestamps[currentIndex] = clampTime(adjusted);
    if (sync.overlapEnds[currentIndex] != null && sync.overlapEnds[currentIndex] <= sync.timestamps[currentIndex]) {
      sync.overlapEnds[currentIndex] = null;
    }
    renderLines(); scrollCurrentIntoView();
    saveNow();
  }

  // แบบเดียวกับระบบเก่า (window.prevLyric): ล้างเวลาท่อนปัจจุบัน + บันทึก แล้วถอยหลัง
  function prevLine() {
    if (currentIndex >= 0) {
      sync.timestamps[currentIndex] = null;
      sync.overlapEnds[currentIndex] = null;
      renderLines();
      saveNow();
      currentIndex--;
      renderLines(); scrollCurrentIntoView();
    } else {
      currentIndex = 0; renderLines();
    }
  }
  function nextLine() { captureCurrent(); }

  let saveInFlight = false;
  let saveQueued = false;
  async function doSave(isAuto=false) {
    if (destroyed) return;
    if (saveInFlight) { saveQueued = true; return; }
    saveInFlight = true;
    try {
      // refresh song from server? no, we keep local edited sync/lyrics only for sync arrays. But we should preserve latest lyrics/title from song state.
      ensureSyncLength();
      const normalized = normalizeSyncArrays(blocks.length, sync.timestamps, sync.singers, sync.overlapEnds);
      sync = normalized;

      // warn if mismatch impossible here since normalized, but keep safety
      const warn = main.querySelector('#lenWarn');
      warn.style.display = 'none'; warn.textContent = '';

      const targetIsCover = coverIndex >= 0;
      let payload;
      if (targetIsCover) {
        const covers = Array.isArray(song.covers) ? JSON.parse(JSON.stringify(song.covers)) : [];
        if (!covers[coverIndex]) { status('ไม่พบ cover ที่เลือก', 'err'); return; }
        covers[coverIndex] = {
          ...covers[coverIndex],
          timestamps: sync.timestamps,
          singers: sync.singers,
          overlapEnds: sync.overlapEnds
        };
        payload = { covers: stripUndefinedDeep(covers) };
      } else {
        payload = {
          timestamps: sync.timestamps,
          singers: sync.singers,
          overlapEnds: sync.overlapEnds
        };
      }

      // final undefined filter
      payload = stripUndefinedDeep(payload);
      status(isAuto ? 'กำลังบันทึกอัตโนมัติ...' : 'กำลังบันทึก...', '');
      // ใช้แบบเดียวกับระบบซิงค์เก่า: อัปเดตเฉพาะเอกสาร songs โดยไม่เขียน songHistory
      // (กันติด permission ของ collection songHistory ที่อาจยังไม่ได้ deploy rules)
      const res = await updateSong(songId, {
        ...song,
        ...payload,
        lyrics: song.lyrics,
        covers: payload.covers ?? song.covers,
        timestamps: payload.timestamps ?? song.timestamps,
        singers: payload.singers ?? song.singers,
        overlapEnds: payload.overlapEnds ?? song.overlapEnds
      }, { skipHistory: true });
      if (!res.ok) {
        status('บันทึกไม่สำเร็จ: ' + (res.errors||[]).join(', '), 'err');
        return;
      }
      // update local song snapshot
      if (targetIsCover) song.covers = payload.covers;
      else { song.timestamps = payload.timestamps; song.singers = payload.singers; song.overlapEnds = payload.overlapEnds; }
      song.lyrics = serializeBlocks();
      setDirty(false);
      status(isAuto ? 'บันทึกอัตโนมัติแล้ว' : 'บันทึกแล้ว', 'ok');
    } catch (e) {
      console.error('sync save failed', e);
      const code = e?.code ? ` (${e.code})` : '';
      status('บันทึกไม่สำเร็จ: ' + (e?.message || e) + code, 'err');
    } finally {
      saveInFlight = false;
      if (saveQueued && !destroyed) {
        saveQueued = false;
        doSave(true).catch(console.error);
      }
    }
  }

  function loadTargetToState() {
    blocks = parseLyrics(song.lyrics || '');
    activeTarget = getTarget(song, coverIndex);
    sync = normalizeSyncArrays(blocks.length, activeTarget.timestamps, activeTarget.singers, activeTarget.overlapEnds);
    currentIndex = Math.min(currentIndex, blocks.length - 1);
    if (currentIndex < -1) currentIndex = -1;
    renderLines();
    updateNowPlaying();
    main.querySelector('#blockCount').textContent = String(blocks.length);
  }

  function loadVideoForCurrentTarget() {
    const id = youtubeId(getAudioPath(song, coverIndex));
    if (!id) { status('ลิงก์ YouTube ของเวอร์ชันนี้ไม่ถูกต้อง', 'err'); return; }
    if (player && playerReady && typeof player.loadVideoById === 'function') {
      player.cueVideoById(id);
    } else {
      pendingVideoId = id;
    }
  }

  async function initPlayer() {
    await loadYouTubeApi();
    if (destroyed) return;
    const id = youtubeId(getAudioPath(song, coverIndex));
    player = new YT.Player('ytPlayerAdmin', {
      width: '100%',
      height: '100%',
      videoId: id || '',
      playerVars: { playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
      events: {
        onReady: () => {
          playerReady = true;
          if (pendingVideoId) { player.cueVideoById(pendingVideoId); pendingVideoId = null; }
        },
        onStateChange: (e) => {
          playing = e.data === YT.PlayerState.PLAYING;
          updateNowPlaying();
        }
      }
    });
  }

  // handlers
  renderVersionOptions();
  versionSelect.onchange = async () => {
    if (dirty && !confirm('มีการแก้ไขยังไม่บันทึก ต้องการสลับเวอร์ชันโดยไม่บันทึกหรือไม่?')) { versionSelect.value = String(coverIndex); return; }
    coverIndex = Number(versionSelect.value);
    loadTargetToState();
    loadVideoForCurrentTarget();
    updateNowPlaying();
    setDirty(false);
    status('');
  };

  main.querySelector('#offsetMs').onchange = (e) => setOffsetMs(Number(e.target.value || 0));
  main.querySelector('#btnCapture').onclick = captureCurrent;
  main.querySelector('#btnPrev').onclick = prevLine;
  main.querySelector('#btnNext').onclick = nextLine;
  main.querySelector('#btnPlayPause').onclick = () => {
    if (!player || typeof player.getPlayerState !== 'function') return;
    const st = player.getPlayerState();
    if (st === 1) player.pauseVideo(); else player.playVideo();
  };
  main.querySelector('#btnSeekBack').onclick = () => { const t=getCurrentTimeSafe(); if(t!=null && player.seekTo) player.seekTo(Math.max(0,t-2), true); };
  main.querySelector('#btnSeekFwd').onclick = () => { const t=getCurrentTimeSafe(); if(t!=null && player.seekTo) player.seekTo(t+2, true); };
  main.querySelector('#btnSave').onclick = () => doSave(false);
  main.querySelector('#btnClearTimes').onclick = () => {
    if (!confirm('ล้างเวลาซิงค์/overlap ของเวอร์ชันนี้ทั้งหมด? (นักร้องจะคงไว้)')) return;
    sync.timestamps = ensureLen([], blocks.length, null);
    sync.overlapEnds = ensureLen([], blocks.length, null);
    sync = normalizeSyncArrays(blocks.length, sync.timestamps, sync.singers, sync.overlapEnds);
    markDirtyAndSchedule();
    renderLines();
  };
  main.querySelector('#btnAddLine').onclick = () => {
    const newBlock = prompt('ใส่ข้อความท่อนใหม่ (ใส่ \\n สำหรับหลายบรรทัดในท่อน):', '');
    if (newBlock === null) return;
    insertBlock(blocks.length - 1, newBlock.replace(/\\n/g, '\n'));
  };
  main.querySelector('#btnCalibrate').onclick = () => startCalibration(setOffsetMs);

  // keyboard
  const onKeyDown = (e) => {
    if (destroyed) return;
    const tag = (e.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
    if (e.code === 'Space') { e.preventDefault(); captureCurrent(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'Backspace') { e.preventDefault(); prevLine(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); nextLine(); }
  };
  window.addEventListener('keydown', onKeyDown);

  const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);

  // hash change guard
  const onHashChange = (e) => {
    if (!dirty) return;
    // let app handle render; but we warn. Can't cancel hashchange reliably; ask and if no, revert.
    // We'll use a simple confirm and restore hash if cancelled.
  };
  window.addEventListener('hashchange', onHashChange);

  // monkey-patch navigate guard via global
  const origNavigate = window.__adminNavigate;
  // app.js will set __adminNavigate

  loadTargetToState();
  setDirty(false);
  await initPlayer();
  renderLines();
  updateNowPlaying();
  tickTimer = setInterval(() => { if (!destroyed) updateNowPlaying(); }, 250);

  // cleanup when main is replaced (simple observer)
  const obs = new MutationObserver(() => {
    if (!document.body.contains(main) || main.dataset.unmounted === '1') {
      destroyed = true;
      clearTimeout(autosaveTimer);
      clearInterval(tickTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('hashchange', onHashChange);
      try { if (player && player.destroy) player.destroy(); } catch {}
      obs.disconnect();
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });

  // expose for app to check dirty
  main.__syncDirty = () => dirty;
  main.__syncSave = () => doSave(false);
}

function startCalibration(setOffsetMs) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) { alert('เบราว์เซอร์ไม่รองรับการวัด latency'); return; }
  const ctx = new AudioCtx();
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;';
  overlay.innerHTML = `<div class="card" style="max-width:520px;width:100%;text-align:center;">
    <h3>วัด latency หูฟัง/ลำโพง</h3>
    <p class="muted">เมื่อได้ยินเสียงบี๊บ ให้กดปุ่มหรือกด Space ให้ตรงจังหวะ (3 ครั้ง)</p>
    <div id="calCount" style="font-size:2rem;margin:14px 0;">0 / 3</div>
    <button class="btn primary" id="calTap">กดเมื่อได้ยินเสียง</button>
    <div style="margin-top:10px;"><button class="btn" id="calCancel">ยกเลิก</button></div>
    <div id="calMsg" class="small" style="margin-top:10px;color:#bbb;"></div>
  </div>`;
  document.body.appendChild(overlay);
  const countEl = overlay.querySelector('#calCount');
  const msgEl = overlay.querySelector('#calMsg');
  let samples = [];
  let nextBeepAt = 0;
  let waiting = false;
  let timer = null;

  function beep(at) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.001;
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(at);
    gain.gain.exponentialRampToValueAtTime(0.2, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.08);
    osc.stop(at + 0.09);
  }

  function schedule() {
    if (samples.length >= 3) return finish();
    const delay = 0.8 + Math.random()*0.6;
    nextBeepAt = ctx.currentTime + delay;
    beep(nextBeepAt);
    waiting = true;
    msgEl.textContent = 'รอฟังเสียงบี๊บ...';
  }

  function tap() {
    if (!waiting) return;
    const now = ctx.currentTime;
    const deltaMs = (now - nextBeepAt) * 1000;
    if (deltaMs < -100) { msgEl.textContent = 'กดเร็วเกินไป รอรอบถัดไป'; return; }
    samples.push(Math.max(0, deltaMs));
    waiting = false;
    countEl.textContent = `${samples.length} / 3`;
    msgEl.textContent = `จับได้ ${Math.round(deltaMs)} ms`;
    if (samples.length >= 3) finish(); else timer = setTimeout(schedule, 700);
  }

  function finish() {
    clearTimeout(timer);
    const avg = Math.round(samples.reduce((a,b)=>a+b,0)/samples.length);
    setOffsetMs(avg);
    msgEl.textContent = `ตั้งค่า offset เป็น ${avg} ms แล้ว`;
    setTimeout(cleanup, 900);
  }

  function cleanup() {
    clearTimeout(timer);
    window.removeEventListener('keydown', onKey);
    overlay.remove();
    ctx.close().catch(()=>{});
  }
  function onKey(e) { if (e.code === 'Space') { e.preventDefault(); tap(); } if (e.key === 'Escape') cleanup(); }
  overlay.querySelector('#calTap').onclick = tap;
  overlay.querySelector('#calCancel').onclick = cleanup;
  window.addEventListener('keydown', onKey);
  timer = setTimeout(schedule, 600);
}
