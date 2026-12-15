# Ultimate JP Mix

เว็บคือ `index.html` + `js/*.js` (ES module, Firebase CDN 10.12.2) แบบ static; ไม่มี build step ของเว็บและไม่มี script `test`/`lint`. UI ภาษาไทย `package.json` มีเฉพาะส่วน Electron.

## จุดที่พลาดได้ง่าย

- `index.html` โหลด module ตามลำดับจนถึง `js/main.js` และมี inline `onclick` จำนวนมาก; โมดูลตั้งค่า `window.*` ให้กันและให้ `pip.js`, `notify.js`, `backup.html` เรียก (`wm`, `db`, `songs`, `isAdmin`, `renderSongList` ฯลฯ) อย่าถอด global เพราะเห็น import/export แล้วคิดว่าพอ
- `js/config.js` แหล่งเดียวของ Firebase project `musix-syn`, `songsCollection`, `ALLOWED_EMAILS`; `backup.html` มีรายการอีเมลแอดมินซ้ำ และ `extension/config.js` duplicate project/key/URL
- `js/config.js` ชี้โปรเจกต์จริงแบบ hardcode และไม่มี `connectFirestoreEmulator`; ห้ามกดปุ่มเขียน/ลบ/backsync บน production
- `js/main.js` ใช้ `ALLOWED_EMAILS` ตั้ง `window.isAdmin` เพื่อซ่อน/แสดง UI เท่านั้น; สิทธิ์จริงอยู่ที่ `firestore.rules` (ไม่มีไฟล์นี้ใน checkout → ตรวจ rules จริงก่อนแตะสิทธิ์)
- ฟิลด์ `songs` ที่ฝ่ายต่างๆ อ่าน: `title, artist, audioPath, hasMv, lyrics, timestamps, singers, overlapEnds, covers, createdAt, plays, seconds`; Cover ใช้ `coverArtist/audioPath` และอาจมี `timestamps/singers/overlapEnds` ของตัวเอง เปลี่ยน schema เฉพาะเฟสที่สั่ง (player/home/extension พึ่งพาชุดเดียวกัน)
- ปล่อยเวอร์ชันต้องแก้ 3 จุดให้ตรง: `changelog.json` (เพิ่มหัว array), `REAL_VERSION/REAL_BUILD` ใน `js/version.js`, `<meta name="app-build">` ใน `index.html` ทดสอบ banner ได้ด้วย `?sim=<version>`
- `index.html` ต่อท้าย `?v=<build>` ให้ asset ในเครื่อง; ถ้าแก้ JS แล้วไม่เห็นการเปลี่ยนแปลง ให้เปิดด้วย `?__r=<สุ่ม>` เพื่อบังคับโหลดใหม่
- `electron/main.js` โหลด `WEB_URL` (default `https://saki007th.github.io/BETAthaijpop/`) ไม่ใช่ `index.html` ในเครื่อง ตั้ง `WEB_URL` ตอนทดสอบ Electron กับเว็บ local; Discord bridge ฟัง `127.0.0.1:8787` และ `js/discord-presence.js` เลือกใช้ `window.electronAPI` (preload) หรือ HTTP bridge
- `extension/` เป็น MV3 โหลด unpacked ได้เลย (ไม่ build) อ่าน Firestore ผ่าน REST แบบ read-only และแคช 30 นาที
- CI `.github/workflows/build-desktop.yml` รันเฉพาะเมื่อเปลี่ยน `electron/**`, `package.json` หรือ workflow เอง; ติดตั้งด้วย `npm install --no-package-lock`; tag release ถูก hardcode `v19.1.*` อย่าใช้เป็นแหล่งความจริงของเวอร์ชัน

## คำสั่ง

- `npm start` / `npm run dev` → Electron; `npm run pack:win` → portable exe; `npm run release` → publish always (ห้ามรันเว้นแต่สั่ง)
- ทดสอบเว็บ: เสิร์ฟ root ด้วย static HTTP server แล้วเปิด `index.html` (ES module/Firebase import ไม่ใช้กับ `file://`)

## กติกาเฟส

- ทำเฉพาะเฟสที่สั่ง; ถ้าจำเป็นต้องแก้ไฟล์นอกขอบเขต ให้หยุดแล้วรายงาน
- ทำใน branch `rework/<เฟส>` commit เป็นก้อนเล็กที่มีข้อความชัดเจน
- ทดสอบกับ Emulator เท่านั้น; ห้ามเขียน/ลบข้อมูล Firestore production
- ห้ามเปลี่ยน schema ของเอกสาร `songs` เว้นแต่เฟสนั้นสั่ง
- แอปผู้ฟัง (เล่นเพลง เนื้อเพลง คาราโอเกะ ยอดวิว) ต้องทำงานเหมือนเดิมหลังจบทุกเฟส
- ไม่ใส่ `innerHTML` จากข้อมูลผู้ใช้โดยไม่ escape
- เป้าหมายคือแยกพื้นที่แอดมินไป `/admin/` ตามแผน `docs/ARCHITECTURE.md` แต่ checkout นี้ไม่มี `.git`, `docs/`, `admin/` หรือ `firestore.rules` ถ้าต้องการสิ่งเหล่านี้ให้แจ้ง แทนการสร้างหรือ `git init` เอง
- จบแต่ละเฟสรายงาน: ไฟล์ที่เพิ่ม/แก้/ลบ, วิธีทดสอบ, สิ่งที่ค้าง/ความเสี่ยง
