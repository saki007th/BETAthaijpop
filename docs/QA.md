# QA Checklist (Manual)

> ทดสอบกับ Firebase Emulator หรือ test project เท่านั้น ห้ามแตะข้อมูล production

## เตรียมก่อนทดสอบ
- เสิร์ฟ root ด้วย static HTTP server แล้วเปิด `/index.html` และ `/admin/`
- ใช้ Firebase Emulator (ถ้ามี) หรือ test project ที่แยกจาก production
- เตรียมบัญชี Google: 1 บัญชีแอดมิน (อยู่ใน `shared/auth.js`) และ 1 บัญชีไม่ใช่แอดมิน
- เปิด Console ของเบราว์เซอร์ไว้ดู error/network

## A. Admin auth / access
- [ ] เปิด `/admin/` ตอนยังไม่ล็อกอิน → เห็นหน้า login
- [ ] ล็อกอินด้วยบัญชีไม่ใช่แอดมิน → ระบบ signOut และแสดงข้อความไม่มีสิทธิ์
- [ ] ล็อกอินด้วยบัญชีแอดมิน → เข้าแผง admin ได้
- [ ] กดออกจากระบบ → กลับหน้า login
- [ ] เปิด route ตรง เช่น `#/songs`, `#/backup` หลัง login → ทำงานถูกต้อง

## B. Songs list / CRUD / restore
- [ ] หน้า `#/songs` โหลดรายการเพลงได้
- [ ] ค้นหา title/artist ได้
- [ ] filter ซิงค์แล้ว/ยังไม่ซิงค์/มี cover ได้
- [ ] sort ใหม่ล่าสุด/เก่าสุด/ชื่อเพลง/ศิลปิน ได้
- [ ] กดเพิ่มเพลง → กรอกข้อมูลครบ → บันทึกสำเร็จ → redirect ไปหน้าแก้ไข
- [ ] กรอกข้อมูลไม่ครบ/ลิงก์ไม่ถูกต้อง → เห็น error ต่อฟิลด์/รวม
- [ ] แก้เพลงแล้วบันทึก → ข้อมูลเปลี่ยน และ `plays/seconds` ไม่ถูกแก้
- [ ] ลบเพลง → มี confirm และเพลงหายจาก list
- [ ] หลังแก้/ลบ มี record ใน songHistory และกด "กู้คืน" ได้
- [ ] กู้คืนแล้วเพลงกลับมา (doc เดิม id เดิม) และ fields หลักครบ

## C. Song editor (lyrics block-count warning)
- [ ] พรีวิว YouTube แสดงเมื่อใส่ลิงก์ถูกต้อง
- [ ] เพิ่ม/ลบ cover ในฟอร์มได้
- [ ] ถ้าเพลงมี timestamps อยู่แล้ว แล้วแก้ lyrics ให้จำนวนท่อนเปลี่ยน → มีเตือนและให้เลือก CLEAR/KEEP
- [ ] เลือก CLEAR → timestamps/singers/overlapEnds ถูกล้าง
- [ ] เลือก KEEP → sync arrays เดิมคงไว้ (ตาม logic ที่กำหนด)

## D. Sync editor
- [ ] เปิด `#/sync/:id` โหลดเพลงถูกตัว
- [ ] YouTube player โหลดได้
- [ ] เปลี่ยนเวอร์ชัน Original/Cover ได้ (cover มี timestamps/singers/overlapEnds แยก)
- [ ] Space จับเวลาและเลื่อนไปท่อนถัดไป
- [ ] ลูกศร/Backspace ย้อนตามที่กำหนด
- [ ] แก้เวลา/นักร้อง/overlap ด้วยมือได้
- [ ] เพิ่มท่อนใหม่ (append) แล้ว block count/arrays เท่ากัน
- [ ] ล้างเวลาซิงค์เวอร์ชันปัจจุบันได้
- [ ] ปุ่มบันทึกบันทึกสำเร็จ
- [ ] autosave ทำงานหลังแก้ไข (debounce) และสถานะเปลี่ยน
- [ ] ออกจากหน้า/เปลี่ยน route ตอนมี dirty state → มีเตือน
- [ ] Calibration วัด latency แล้วบันทึก `localStorage.admin_audio_offset` และค่าถูกใช้ตอนจับเวลา
- [ ] ทุก save: ความยาว timestamps/singers/overlapEnds = จำนวน block จาก parseLyrics และไม่มี undefined

## E. Singer colors
- [ ] โหลดสีจาก `settings/singerColors` ได้
- [ ] เพิ่ม/แก้/ลบสีแล้วบันทึกได้
- [ ] หน้า sync editor แสดงสี/รายชื่อ singer ที่มีอยู่

## F. Discord settings
- [ ] โหลดค่า `settings/discord` ได้
- [ ] แก้ clientId/downloadUrl แล้วบันทึกได้
- [ ] ค่าไม่กระทบการเล่นเพลงฝั่งผู้ฟัง

## G. Backup / restore
- [ ] Export songs+settings ได้เป็นไฟล์ JSON
- [ ] Import: เลือกไฟล์แล้ว dry-run แสดงจำนวน create/overwrite ก่อน
- [ ] Import ไฟล์ที่มี `userData` → ถูกปฏิเสธพร้อมคำอธิบาย
- [ ] Import ที่ผ่าน dry-run แล้วยืนยัน → เขียน songs/settings สำเร็จ
- [ ] ปุ่ม Backfill plays/seconds เติมเฉพาะ field ที่ขาดเป็น 0
- [ ] `backup.html` redirect ไป `admin/#/backup`

## H. View counter / listener regression (ต้องเหมือนเดิม)
- [ ] เปิดเว็บผู้ฟัง (`index.html`) เล่นเพลงได้ปกติ
- [ ] เนื้อเพลงแสดงปกติ และ sync เวลาเดิมทำงานปกติ
- [ ] คาราโอเกะทำงานปกติ
- [ ] เริ่มเล่นเพลงใหม่ → `plays` เพิ่ม 1 ครั้ง (ผ่าน logic เดิม)
- [ ] จบ session/เปลี่ยนเพลง → `seconds` ถูกบันทึกตาม logic เดิม
- [ ] ไม่มี permission error จาก view counter สำหรับผู้ใช้ที่ล็อกอินตาม rules ที่ตั้งไว้
- [ ] หน้า desktop/mobile layout ไม่พัง

## I. Firestore Rules (Emulator tests - แนวทาง)
> รันใน Emulator เท่านั้น

### songs
- [ ] อ่าน songs ได้โดยไม่ต้องล็อกอิน (public read)
- [ ] ผู้ใช้ไม่ใช่แอดมิน create/update/delete songs → ถูกปฏิเสธ
- [ ] แอดมิน create/update/delete songs → สำเร็จ
- [ ] ผู้ใช้ล็อกอินอัปเดตได้เฉพาะ `plays/seconds` แบบ increment ที่ valid
- [ ] ผู้ใช้ล็อกอินห้ามแก้ field อื่นของ songs พร้อมกัน

### settings
- [ ] อ่าน settings ได้ (public read ตาม rules ที่ใช้)
- [ ] ไม่ใช่แอดมินเขียน settings → ถูกปฏิเสธ
- [ ] แอดมินเขียน settings → สำเร็จ

### songHistory
- [ ] แอดมินอ่าน/เขียน songHistory ได้
- [ ] ไม่ใช่แอดมินอ่าน/เขียน songHistory → ถูกปฏิเสธ

### userData
- [ ] ผู้ใช้ล็อกอินอ่าน/เขียนได้เฉพาะ `userData/{uid}` ของตัวเอง
- [ ] ผู้ใช้คนอื่นอ่าน/เขียน userData ของ uid อื่น → ถูกปฏิเสธ

## เคสที่ควรจับเพิ่มเติม
- เพลงเก่าที่ไม่มี timestamps/singers/overlapEnds/covers/plays/seconds บาง field → เปิดดู/แก้/ซิงค์ได้โดยไม่พัง
- Cover ที่ไม่มี timestamps/singers/overlapEnds → sync editor สร้าง array ว่างให้ตาม block count ตอนบันทึก
- บันทึก sync แล้วไม่มีค่า undefined ใน payload
