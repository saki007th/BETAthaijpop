import { getDiscordSettings, saveDiscordSettings } from "../services/settings.js";
import { escapeHtml } from "../services/common.js";

export async function renderDiscord(main) {
  main.innerHTML = `
    <div class="topbar">
      <div><h1>ตั้งค่า Discord</h1><div class="muted">ตั้งค่า Discord Rich Presence (settings/discord)</div></div>
    </div>
    <div class="card" style="max-width:760px;">
      <label>Discord Application Client ID</label>
      <input id="clientId" type="text" placeholder="เช่น 123456789012345678">
      <label>ลิงก์ดาวน์โหลด/หน้าโปรเจกต์ (แสดงในปุ่ม Discord)</label>
      <input id="downloadUrl" type="url" placeholder="https://...">
      <div class="row" style="margin-top:14px;">
        <button class="btn primary" id="btnSave">บันทึก</button>
        <span id="status" class="status"></span>
      </div>
      <div class="small" style="margin-top:10px;">หมายเหตุ: ส่วนนี้เป็นการตั้งค่าฝั่งแอดมินเท่านั้น ฟีเจอร์ presence ฝั่งผู้ฟังยังทำงานจากโค้ดเดิม</div>
    </div>`;

  const status = main.querySelector('#status');
  try {
    const s = await getDiscordSettings();
    main.querySelector('#clientId').value = s.clientId || '';
    main.querySelector('#downloadUrl').value = s.downloadUrl || 'https://github.com/saki007ster/jp-mix';
  } catch (e) {
    status.className = 'status err';
    status.textContent = 'โหลดค่าไม่สำเร็จ: ' + (e?.message || e);
  }

  main.querySelector('#btnSave').onclick = async () => {
    status.className = 'status';
    status.textContent = 'กำลังบันทึก...';
    try {
      await saveDiscordSettings({
        clientId: main.querySelector('#clientId').value,
        downloadUrl: main.querySelector('#downloadUrl').value
      });
      status.className = 'status ok';
      status.textContent = 'บันทึกแล้ว';
    } catch (e) {
      console.error(e);
      status.className = 'status err';
      status.textContent = 'บันทึกไม่สำเร็จ: ' + (e?.message || e);
    }
  };
}
