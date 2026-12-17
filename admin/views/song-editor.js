import { getSong, createSong, updateSong, listSongs } from "../services/songs.js";
import { getSingerColors } from "../services/settings.js";
import { escapeHtml, youtubeId } from "../services/common.js";
import { parseLyrics } from "../../shared/lyrics.js";

function emptyCover() {
  return { coverId: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), coverArtist: '', audioPath: '', timestamps: null, singers: null, overlapEnds: [] };
}

function collectArtistNames(songs, colors) {
  const set = new Set();
  (songs || []).forEach(s => {
    String(s.artist || '').split(',').forEach(x => { const t = x.trim(); if (t) set.add(t); });
    (s.covers || []).forEach(c => { const t = String(c.coverArtist || '').trim(); if (t) set.add(t); });
    (s.singers || []).forEach(sg => String(sg || '').split(',').forEach(x => { const t = x.trim(); if (t) set.add(t); }));
    (s.covers || []).forEach(c => (c.singers || []).forEach(sg => String(sg || '').split(',').forEach(x => { const t = x.trim(); if (t) set.add(t); })));
  });
  Object.keys(colors || {}).forEach(n => { const t = String(n || '').trim(); if (t) set.add(t); });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
}

export async function renderSongEditor(main, { mode, songId }) {
  const isEdit = mode === 'edit';
  let [song, songs, singerColors] = await Promise.all([
    isEdit ? getSong(songId) : Promise.resolve(null),
    listSongs().catch(() => []),
    getSingerColors().catch(() => ({}))
  ]);
  if (isEdit && !song) {
    main.innerHTML = `<div class="card"><div class="status err">ไม่พบเพลงนี้</div><a class="btn" href="#/songs">กลับ</a></div>`;
    return;
  }
  const artistNames = collectArtistNames(songs, singerColors);

  const draft = {
    title: song?.title || '',
    artist: song?.artist || '',
    audioPath: song?.audioPath || '',
    hasMv: song?.hasMv !== false,
    lyrics: song?.lyrics || '',
    covers: Array.isArray(song?.covers) ? JSON.parse(JSON.stringify(song.covers)) : []
  };

  main.innerHTML = `
    <div class="topbar">
      <div>
        <h1>${isEdit ? 'แก้ไขเพลง' : 'เพิ่มเพลงใหม่'}</h1>
        <div class="muted">${isEdit ? escapeHtml(song.title || songId) : 'กรอกข้อมูลเพลงแล้วบันทึก'}</div>
      </div>
      <div class="row">
        <a class="btn" href="#/songs">กลับรายการ</a>
        ${isEdit ? `<a class="btn" href="#/sync/${encodeURIComponent(songId)}">หน้าซิงค์</a>` : ''}
      </div>
    </div>

    <div class="grid cols-2">
      <div class="card">
        <label>ชื่อเพลง *</label>
        <input id="fTitle" type="text" value="${escapeHtml(draft.title)}">
        <label>ศิลปิน</label>
        <input id="fArtist" type="text" list="artistNamesDatalist" value="${escapeHtml(draft.artist)}" placeholder="เช่น Miku, Rin">
        <datalist id="artistNamesDatalist">${artistNames.map(n => `<option value="${escapeHtml(n)}"></option>`).join('')}</datalist>
        <div class="small">เลือกจากรายชื่อที่มีในระบบได้ หรือพิมพ์ชื่อใหม่เอง (หลายคนคั่นด้วย ,)</div>
        <label>ลิงก์ YouTube *</label>
        <input id="fAudio" type="url" value="${escapeHtml(draft.audioPath)}" placeholder="https://www.youtube.com/watch?v=...">
        <label style="display:flex;gap:8px;align-items:center;margin-top:12px;">
          <input id="fHasMv" type="checkbox" ${draft.hasMv ? 'checked' : ''} style="width:auto;"> มี MV (วิดีโอ)
        </label>
        <label>เนื้อเพลง *</label>
        <textarea id="fLyrics">${escapeHtml(draft.lyrics)}</textarea>
        <div class="small">แยกบล็อกด้วยบรรทัดว่าง 1 บรรทัด (เหมือนระบบเดิม)</div>

        <div id="syncWarning" class="notice hidden"></div>
        <div id="formErrors" class="status err"></div>
        <div class="row" style="margin-top:14px;">
          <button class="btn primary" id="btnSave">บันทึก</button>
          <span id="saveStatus" class="status"></span>
        </div>
      </div>

      <div class="card">
        <h3 class="section-title">ตัวอย่างวิดีโอ</h3>
        <div class="preview" id="ytPreview"><div class="small" style="padding:16px;">ใส่ลิงก์ YouTube เพื่อพรีวิว</div></div>
        <hr class="sep">
        <div class="row spread">
          <h3 class="section-title" style="margin:0;">Covers (ถ้ามี)</h3>
          <button class="btn" id="btnAddCover" type="button">+ เพิ่ม Cover</button>
        </div>
        <div id="coversWrap" style="margin-top:10px;"></div>
      </div>
    </div>
  `;

  const fTitle = main.querySelector('#fTitle');
  const fArtist = main.querySelector('#fArtist');
  const fAudio = main.querySelector('#fAudio');
  const fHasMv = main.querySelector('#fHasMv');
  const fLyrics = main.querySelector('#fLyrics');
  const coversWrap = main.querySelector('#coversWrap');
  const formErrors = main.querySelector('#formErrors');
  const saveStatus = main.querySelector('#saveStatus');
  const syncWarning = main.querySelector('#syncWarning');

  function renderPreview() {
    const id = youtubeId(fAudio.value.trim());
    const box = main.querySelector('#ytPreview');
    box.innerHTML = id
      ? `<iframe src="https://www.youtube.com/embed/${escapeHtml(id)}" allowfullscreen loading="lazy"></iframe>`
      : `<div class="small" style="padding:16px;">ใส่ลิงก์ YouTube ที่ถูกต้องเพื่อพรีวิว</div>`;
  }

  function renderCovers() {
    if (!draft.covers.length) { coversWrap.innerHTML = `<div class="small">ยังไม่มี cover</div>`; return; }
    coversWrap.innerHTML = draft.covers.map((c, i) => `
      <div style="border:1px solid var(--line);border-radius:10px;padding:10px;margin-bottom:10px;">
        <div class="row spread"><b>Cover #${i+1}</b><button class="btn danger" data-rm-cover="${i}" type="button">ลบ</button></div>
        <label>ชื่อคนร้อง/เวอร์ชัน</label>
        <input type="text" data-cover-artist="${i}" list="artistNamesDatalist" value="${escapeHtml(c.coverArtist||'')}">
        <label>ลิงก์ YouTube</label>
        <input type="url" data-cover-audio="${i}" value="${escapeHtml(c.audioPath||'')}">
      </div>`).join('');
    coversWrap.querySelectorAll('[data-rm-cover]').forEach(btn => btn.onclick = () => { draft.covers.splice(Number(btn.dataset.rmCover),1); renderCovers(); });
    coversWrap.querySelectorAll('[data-cover-artist]').forEach(inp => inp.oninput = () => { draft.covers[Number(inp.dataset.coverArtist)].coverArtist = inp.value; });
    coversWrap.querySelectorAll('[data-cover-audio]').forEach(inp => inp.oninput = () => { draft.covers[Number(inp.dataset.coverAudio)].audioPath = inp.value; });
  }

  function checkSyncImpact() {
    if (!isEdit || !song) { syncWarning.classList.add('hidden'); syncWarning.textContent=''; return { changed:false, blocksNow:0, blocksBefore:0 }; }
    const before = parseLyrics(song.lyrics || '').length;
    const now = parseLyrics(fLyrics.value || '').length;
    const hasTimestamps = (song.timestamps||[]).some(t => typeof t === 'number') || (song.covers||[]).some(c => (c.timestamps||[]).some(t=>typeof t==='number'));
    const changed = before !== now;
    if (changed && hasTimestamps) {
      syncWarning.classList.remove('hidden');
      syncWarning.innerHTML = `⚠️ จำนวนบล็อกเนื้อเพลงเปลี่ยนจาก <b>${before}</b> เป็น <b>${now}</b> และเพลงนี้มีข้อมูลซิงค์อยู่ การบันทึกจะให้คุณเลือก "ล้างข้อมูลซิงค์" หรือ "คงไว้" (อาจไม่ตรงบล็อก)`;
    } else {
      syncWarning.classList.add('hidden');
      syncWarning.textContent = '';
    }
    return { changed, before, now, hasTimestamps };
  }

  fAudio.oninput = renderPreview;
  fLyrics.oninput = checkSyncImpact;
  main.querySelector('#btnAddCover').onclick = () => { draft.covers.push(emptyCover()); renderCovers(); };

  main.querySelector('#btnSave').onclick = async () => {
    formErrors.textContent = '';
    saveStatus.className='status'; saveStatus.textContent = 'กำลังตรวจข้อมูล...';

    const payload = {
      title: fTitle.value.trim(),
      artist: fArtist.value.trim(),
      audioPath: fAudio.value.trim(),
      hasMv: !!fHasMv.checked,
      lyrics: fLyrics.value,
      covers: draft.covers.map(c => ({
        ...c,
        coverId: c.coverId || ('c_' + Date.now() + '_' + Math.random().toString(36).slice(2,7)),
        coverArtist: (c.coverArtist||'').trim(),
        audioPath: (c.audioPath||'').trim(),
        timestamps: Array.isArray(c.timestamps) ? c.timestamps : (c.timestamps ?? null),
        singers: Array.isArray(c.singers) ? c.singers : (c.singers ?? null),
        overlapEnds: Array.isArray(c.overlapEnds) ? c.overlapEnds : []
      })).filter(c => c.coverArtist || c.audioPath)
    };

    // sync impact decision
    if (isEdit) {
      const impact = checkSyncImpact();
      if (impact.changed && impact.hasTimestamps) {
        const choice = prompt('จำนวนบล็อกเนื้อเพลงเปลี่ยนและมีข้อมูลซิงค์อยู่\nพิมพ์ CLEAR เพื่อล้างข้อมูลซิงค์ทั้งหมด\nพิมพ์ KEEP เพื่อคงข้อมูลซิงค์เดิมไว้\n(ยกเลิกเพื่อกลับไปแก้ไข)', 'CLEAR');
        if (choice === null) { saveStatus.textContent=''; return; }
        if (choice.toUpperCase() === 'CLEAR') {
          payload.timestamps = [];
          payload.singers = [];
          payload.overlapEnds = [];
          payload.covers = payload.covers.map(c => ({ ...c, timestamps: [], singers: [], overlapEnds: [] }));
        } else if (choice.toUpperCase() === 'KEEP') {
          // keep existing sync arrays from song
          payload.timestamps = Array.isArray(song.timestamps) ? song.timestamps : [];
          payload.singers = Array.isArray(song.singers) ? song.singers : [];
          payload.overlapEnds = Array.isArray(song.overlapEnds) ? song.overlapEnds : [];
          payload.covers = payload.covers.map(c => {
            const old = (song.covers||[]).find(x => x.coverId && x.coverId === c.coverId) || {};
            return {
              ...c,
              timestamps: Array.isArray(old.timestamps) ? old.timestamps : (c.timestamps ?? null),
              singers: Array.isArray(old.singers) ? old.singers : (c.singers ?? null),
              overlapEnds: Array.isArray(old.overlapEnds) ? old.overlapEnds : (Array.isArray(c.overlapEnds)?c.overlapEnds:[])
            };
          });
        } else {
          saveStatus.textContent = 'ยกเลิกการบันทึก (ต้องพิมพ์ CLEAR หรือ KEEP)';
          return;
        }
      } else {
        // no block-count change: preserve existing sync arrays/covers sync details automatically
        payload.timestamps = Array.isArray(song.timestamps) ? song.timestamps : [];
        payload.singers = Array.isArray(song.singers) ? song.singers : [];
        payload.overlapEnds = Array.isArray(song.overlapEnds) ? song.overlapEnds : [];
        payload.covers = payload.covers.map(c => {
          const old = (song.covers||[]).find(x => x.coverId && x.coverId === c.coverId) || (song.covers||[]).find(x => x.audioPath === c.audioPath && x.coverArtist === c.coverArtist) || {};
          return {
            ...old,
            ...c,
            timestamps: (c.timestamps !== undefined && c.timestamps !== null) ? c.timestamps : (old.timestamps ?? null),
            singers: (c.singers !== undefined && c.singers !== null) ? c.singers : (old.singers ?? null),
            overlapEnds: Array.isArray(c.overlapEnds) && c.overlapEnds.length ? c.overlapEnds : (Array.isArray(old.overlapEnds) ? old.overlapEnds : [])
          };
        });
      }
    }

    const op = isEdit ? updateSong(songId, payload) : createSong(payload);
    saveStatus.textContent = 'กำลังบันทึก...';
    const res = await op;
    if (!res.ok) {
      saveStatus.textContent = '';
      formErrors.innerHTML = (res.errors||['บันทึกไม่สำเร็จ']).map(e => `<div>• ${escapeHtml(e)}</div>`).join('');
      return;
    }
    saveStatus.className='status ok';
    saveStatus.textContent = 'บันทึกแล้ว';
    if (!isEdit) {
      location.hash = `#/songs/${encodeURIComponent(res.id)}`;
    } else {
      song = await getSong(songId);
      draft.covers = Array.isArray(song?.covers) ? JSON.parse(JSON.stringify(song.covers)) : draft.covers;
      checkSyncImpact();
    }
  };

  renderPreview();
  renderCovers();
  checkSyncImpact();
}
