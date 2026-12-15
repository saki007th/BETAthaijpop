import { getSingerColors, saveSingerColors } from "../services/settings.js";
import { escapeHtml } from "../services/common.js";

export async function renderSingerColors(main) {
  main.innerHTML = `
    <div class="topbar">
      <div><h1>สีนักร้อง</h1><div class="muted">จัดการสีประจำตัวนักร้อง (settings/singerColors)</div></div>
    </div>
    <div class="card">
      <div class="row" style="margin-bottom:12px;">
        <input id="newName" type="text" placeholder="ชื่อนักร้อง" style="max-width:260px;">
        <input id="newColor" type="color" value="#0a84ff" style="width:70px;padding:4px;">
        <button class="btn" id="btnAdd">เพิ่ม/อัปเดต</button>
        <button class="btn primary" id="btnSave">บันทึกทั้งหมด</button>
      </div>
      <div id="status" class="status"></div>
      <div id="list"></div>
    </div>`;

  const status = main.querySelector('#status');
  const list = main.querySelector('#list');
  let colors = {};

  function render() {
    const entries = Object.entries(colors).sort((a, b) => a[0].localeCompare(b[0], 'th'));
    if (!entries.length) { list.innerHTML = '<div class="muted">ยังไม่มีข้อมูลสี</div>'; return; }
    list.innerHTML = entries.map(([name, color]) => `
      <div class="row" style="padding:8px 0;border-bottom:1px solid var(--line);">
        <span style="width:18px;height:18px;border-radius:50%;background:${escapeHtml(color || '#666')};display:inline-block;border:1px solid var(--line);"></span>
        <div style="min-width:180px;flex:1;">${escapeHtml(name)}</div>
        <input type="color" data-color="${escapeHtml(name)}" value="${escapeHtml(color || '#888888')}" style="width:70px;padding:4px;">
        <input type="text" data-hex="${escapeHtml(name)}" value="${escapeHtml(color || '')}" style="width:130px;">
        <button class="btn danger" data-del="${escapeHtml(name)}">ลบ</button>
      </div>`).join('');
    list.querySelectorAll('[data-color]').forEach(inp => inp.oninput = () => {
      colors[inp.dataset.color] = inp.value;
      const hex = list.querySelector(`[data-hex="${CSS.escape(inp.dataset.color)}"]`);
      if (hex) hex.value = inp.value;
      render();
    });
    list.querySelectorAll('[data-hex]').forEach(inp => inp.oninput = () => { colors[inp.dataset.hex] = inp.value.trim(); });
    list.querySelectorAll('[data-del]').forEach(btn => btn.onclick = () => { delete colors[btn.dataset.del]; render(); });
  }

  async function load() {
    status.textContent = 'กำลังโหลด...';
    try {
      colors = await getSingerColors();
      status.className = 'status ok';
      status.textContent = `โหลดแล้ว ${Object.keys(colors).length} คน`;
      render();
    } catch (e) {
      console.error(e);
      status.className = 'status err';
      status.textContent = 'โหลดไม่สำเร็จ: ' + (e?.message || e);
    }
  }

  main.querySelector('#btnAdd').onclick = () => {
    const name = main.querySelector('#newName').value.trim();
    const color = main.querySelector('#newColor').value;
    if (!name) return;
    colors[name] = color;
    main.querySelector('#newName').value = '';
    render();
  };

  main.querySelector('#btnSave').onclick = async () => {
    status.className = 'status';
    status.textContent = 'กำลังบันทึก...';
    try {
      colors = await saveSingerColors(colors);
      status.className = 'status ok';
      status.textContent = 'บันทึกแล้ว';
      render();
    } catch (e) {
      console.error(e);
      status.className = 'status err';
      status.textContent = 'บันทึกไม่สำเร็จ: ' + (e?.message || e);
    }
  };

  await load();
}
