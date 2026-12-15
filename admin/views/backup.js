import { exportBackup, validateBackupPayload, dryRunImport, applyImport, downloadBackupFile, backfillSongPlays } from "../services/backup.js";
import { escapeHtml } from "../services/common.js";

export async function renderBackup(main) {
  main.innerHTML = `
    <div class="topbar">
      <div><h1>สำรอง / กู้คืนข้อมูล</h1><div class="muted">สำรอง/นำเข้า songs และ settings ผ่าน service กลาง (ไม่แตะ userData)</div></div>
    </div>

    <div class="grid cols-2">
      <div class="card">
        <h3 class="section-title">ส่งออกข้อมูล (Export)</h3>
        <label style="display:flex;gap:8px;align-items:center;"><input type="checkbox" id="exSongs" checked style="width:auto;"> เพลง (songs)</label>
        <label style="display:flex;gap:8px;align-items:center;"><input type="checkbox" id="exSettings" checked style="width:auto;"> ตั้งค่า (settings/singerColors, discord)</label>
        <div class="notice" style="margin-top:12px;">ระบบนี้ไม่ export/import <b>userData</b> (คิว/เพลย์ลิสต์/สถิติผู้ใช้) เพื่อความปลอดภัยและลดความเสี่ยงทับข้อมูลผู้ใช้</div>
        <div class="row" style="margin-top:12px;">
          <button class="btn primary" id="btnExport">ดาวน์โหลดไฟล์สำรอง</button>
          <span id="exportStatus" class="status"></span>
        </div>
      </div>

      <div class="card">
        <h3 class="section-title">นำเข้าข้อมูล (Import)</h3>
        <input type="file" id="importFile" accept=".json,application/json">
        <div class="small" style="margin-top:8px;">ขั้นตอน: เลือกไฟล์ → ตรวจสอบ (dry-run) → ยืนยันนำเข้า</div>
        <div class="row" style="margin-top:12px;">
          <button class="btn" id="btnDryRun">ตรวจสอบไฟล์ (Dry-run)</button>
          <button class="btn primary" id="btnApply" disabled>ยืนยันนำเข้า</button>
        </div>
        <div id="importStatus" class="status"></div>
        <div id="dryRunResult" class="small" style="margin-top:10px;white-space:pre-wrap;"></div>
      </div>
    </div>

    <div class="card" style="margin-top:16px;">
      <h3 class="section-title">เครื่องมือดูแลข้อมูล</h3>
      <p class="muted">เติมฟิลด์ <code>plays</code>/<code>seconds</code> ที่ขาดให้เป็น 0 (ไม่แตะค่าเดิมที่มีอยู่)</p>
      <div class="row">
        <button class="btn" id="btnBackfill">รัน Backfill plays/seconds</button>
        <span id="toolStatus" class="status"></span>
      </div>
    </div>
  `;

  const exportStatus = main.querySelector('#exportStatus');
  const importStatus = main.querySelector('#importStatus');
  const dryRunResult = main.querySelector('#dryRunResult');
  const btnApply = main.querySelector('#btnApply');
  let pendingPayload = null;

  main.querySelector('#btnExport').onclick = async () => {
    exportStatus.className='status'; exportStatus.textContent='กำลังดึงข้อมูล...';
    try {
      const payload = await exportBackup({
        includeSongs: main.querySelector('#exSongs').checked,
        includeSettings: main.querySelector('#exSettings').checked
      });
      downloadBackupFile(payload);
      exportStatus.className='status ok';
      exportStatus.textContent = `ดาวน์โหลดแล้ว (songs: ${(payload.songs||[]).length}, settings: ${Object.keys(payload.settings||{}).length})`;
    } catch (e) {
      console.error(e); exportStatus.className='status err'; exportStatus.textContent = 'ส่งออกไม่สำเร็จ: ' + (e?.message||e);
    }
  };

  async function readFile() {
    const f = main.querySelector('#importFile').files?.[0];
    if (!f) throw new Error('กรุณาเลือกไฟล์ JSON');
    const text = await f.text();
    return JSON.parse(text);
  }

  main.querySelector('#btnDryRun').onclick = async () => {
    importStatus.className='status'; importStatus.textContent='กำลังตรวจสอบไฟล์...';
    dryRunResult.textContent=''; btnApply.disabled = true; pendingPayload = null;
    try {
      const payload = await readFile();
      // basic shape check (includes userData rejection)
      const v = validateBackupPayload(payload);
      if (!v.ok) {
        importStatus.className='status err';
        importStatus.textContent = 'ไฟล์ไม่ผ่านการตรวจสอบ';
        dryRunResult.textContent = v.errors.map(e=>`- ${e}`).join('\n');
        return;
      }
      const plan = await dryRunImport(payload);
      if (!plan.ok) {
        importStatus.className='status err';
        importStatus.textContent = 'ตรวจสอบไม่ผ่าน';
        dryRunResult.textContent = (plan.errors||[]).map(e=>`- ${e}`).join('\n');
        return;
      }
      pendingPayload = payload;
      btnApply.disabled = false;
      importStatus.className='status ok';
      importStatus.textContent = `พร้อมนำเข้า: สร้าง ${plan.plan.createSongs} / เขียนทับ ${plan.plan.overwriteSongs} เพลง, settings ${plan.plan.settingsDocs} รายการ`;
      dryRunResult.textContent = plan.plan.details.slice(0,200).map(x=>`• ${x}`).join('\n') + (plan.plan.details.length>200 ? `\n... และอีก ${plan.plan.details.length-200} รายการ` : '');
    } catch (e) {
      console.error(e);
      importStatus.className='status err';
      importStatus.textContent = 'อ่าน/ตรวจสอบไฟล์ไม่สำเร็จ: ' + (e?.message||e);
    }
  };

  btnApply.onclick = async () => {
    if (!pendingPayload) return;
    if (!confirm('ยืนยันนำเข้าข้อมูล? ระบบจะเขียนทับ songs/settings ตามไฟล์ที่ตรวจสอบแล้ว')) return;
    btnApply.disabled = true;
    importStatus.className='status'; importStatus.textContent='กำลังนำเข้า...';
    try {
      const res = await applyImport(pendingPayload);
      if (!res.ok) {
        importStatus.className='status err'; importStatus.textContent='นำเข้าไม่สำเร็จ: ' + (res.errors||[]).join(', ');
        btnApply.disabled = false;
        return;
      }
      importStatus.className='status ok'; importStatus.textContent = `นำเข้าสำเร็จ (songs: ${res.songsWritten}, settings: ${res.settingsWritten})`;
      pendingPayload = null;
    } catch (e) {
      console.error(e); importStatus.className='status err'; importStatus.textContent='นำเข้าไม่สำเร็จ: ' + (e?.message||e);
      btnApply.disabled = false;
    }
  };

  main.querySelector('#btnBackfill').onclick = async () => {
    const el = main.querySelector('#toolStatus');
    if (!confirm('รัน backfill plays/seconds=0 สำหรับเพลงที่ขาดฟิลด์?')) return;
    el.className='status'; el.textContent='กำลังทำงาน...';
    try {
      const res = await backfillSongPlays();
      el.className='status ok'; el.textContent = `เสร็จแล้ว สแกน ${res.scanned} เพลง อัปเดต ${res.updated} เพลง`;
    } catch(e) {
      console.error(e); el.className='status err'; el.textContent='ล้มเหลว: ' + (e?.message||e);
    }
  };
}
