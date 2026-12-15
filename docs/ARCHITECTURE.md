# ARCHITECTURE (Phase 0)

เอกสารอ้างอิงจากโค้ดจริง ณ วันที่ทำ rework (อ่านอย่างเดียว ไม่แก้โค้ดแอปผู้ฟัง)

## 1) Schema (จากโค้ดจริง)

### `songs/{songId}`
ฟิลด์ที่อ่าน/เขียนในโค้ด (ทุกจุดต้องคงอยู่/อ่านได้เหมือนเดิม):

| ฟิลด์ | ชนิดที่โค้ดคาด | ใช้ที่ | หมายเหตุ |
|---|---|---|---|
| `id` | string (doc id) | ทุกหน้า | ใส่เพิ่มตอน fetch (`{ id: docSnap.id, ...data }`) ไม่ได้เก็บเป็น field ใน doc |
| `title` | string | library/player/home/stats/artists/notify/extension | บังคับตอนเพิ่มเพลง |
| `artist` | string | library/player/home/stats/artists | แยกนักร้องด้วย `getSingersList()` รองรับ `[A] [B]`, `, / &` |
| `audioPath` | string (YouTube URL) | library/player/home/notify/extension | ใช้ `extractYouTubeID()` |
| `hasMv` | boolean | library/player | default ใน UI เป็น `true`; ตอน fetch ใช้ `data.hasMv !== false` |
| `lyrics` | string | library/player/admin sync concept | แยกท่อนด้วย regex `/\n\s*\n/` (บรรทัดว่าง 1+ บรรทัด) |
| `timestamps` | number[] (วินาที) | player/sync | index ตรงกับท่อน lyrics; ค่าว่างเป็น `null` ได้; เก็บทศนิยม (toFixed(1) ตอนแก้/จับเวลา) |
| `singers` | string[] | player/sync | index ตรงท่อน; ค่าว่าง `""`; อาจเก็บหลายคนคั่นด้วย `,` |
| `overlapEnds` | number[] | player/sync | optional; index ตรงท่อน; `null` = จบที่เริ่มท่อนถัดไป |
| `covers` | array<object> | library/player | แต่ละ cover: `{ coverId, coverArtist, audioPath, timestamps, singers, overlapEnds }` (timestamps/singers/overlapEnds ของ cover แยกจากเพลงหลัก) |
| `createdAt` | number (ms epoch) | library/home/notify/artists | ใส่ `Date.now()` ตอนสร้าง |
| `plays` | number | library/home/stats/player counter | default 0; สาธารณะเพิ่มผ่าน increment |
| `seconds` | number | library/home/stats/player counter | default 0; วินาทีฟังสะสม |

จุดที่สร้างเพลงใหม่ (`js/library.js` saveSong -> addDoc): `{ title, artist, audioPath, lyrics, hasMv, timestamps: [], singers: [], covers: validCovers, createdAt: Date.now(), plays: 0, seconds: 0 }`

จุดที่แก้เพลง (`js/library.js` saveSong -> updateDoc): `{ title, artist, audioPath, lyrics, hasMv, covers: validCovers }` (ไม่แตะ timestamps/singers/overlapEnds/plays/seconds/createdAt)

จุดที่ซิงค์ (`js/player.js` saveTimestampsToFirebase): อัปเดต `{ timestamps, singers, overlapEnds, (lyrics ถ้า updateLyricsText) }` หรือถ้าเป็น cover จะอัปเดต `{ covers: [...] }` (ทั้ง array)

จุดที่นับวิว (`js/stats.js` bumpSongCounter -> updateDoc): `{ plays: increment(n) }` และ/หรือ `{ seconds: increment(n) }` (เฉพาะผู้ล็อกอิน)

จุด backfill (`js/library.js` backfillSongPlays): เติม field ที่ขาดเป็น 0 ด้วย updateDoc; seed จาก userData ด้วย `increment(...)`.

### `settings/{docId}`
อ่าน/เขียนตาม doc id โดยตรง (ไม่ list ทั้ง collection ใน flow หลัก ยกเว้น backup):

| doc | ฟิลด์ที่ใช้ | อ่าน | เขียน |
|---|---|---|---|
| `settings/singerColors` | map `{ [singerName]: "#hex" }` | `js/singerColors.js` initializeSingerColors | `js/singerColors.js` initializeSingerColors (สร้าง default ถ้าไม่มี), openSingerColorManager (setDoc merge) |
| `settings/discord` | `{ clientId, downloadUrl, updatedAt? }` | `js/discord-presence.js` loadDiscordSettings | `js/discord-presence.js` ปุ่มบันทึกแอดมิน (setDoc merge) |

`backup.html` พยายาม `getDocs(collection(db,'settings'))` ก่อน ถ้าไม่ได้ (rules) จะ fallback ไปอ่าน `settings/singerColors`, `settings/discord` ทีละ doc.

### `userData/{uid}`
เอกสารต่อผู้ใช้ 1 คน (uid = `auth.currentUser.uid`):

| ฟิลด์ | ชนิด | ใช้ที่ |
|---|---|---|
| `queue` | string[] (song ids) | `js/userdata.js` |
| `playlists` | array `{ pid, name, songIds: string[] }` | `js/userdata.js` |
| `stats` | object | `js/stats.js` |

โครง `stats` (จาก `js/stats.js` defaultStats/_stampDefaults): 
```js
{ totalSeconds:number, totalPlays:number, todaySeconds:number, todayCount:number, lastDate:"YYYY-MM-DD",
  songs: { [songId]: { plays:number, seconds:number } },
  recent: [{ songId, ts, sec }] } // สูงสุด 8 รายการ
```
การเขียน: `setDoc(ref, { queue/playlists/stats }, { merge: true })` (แยก field). อ่าน: `getDoc` ครั้งเดียวแล้วใช้ทั้ง queue/playlists/stats.

### คอลเลกชันอื่นที่พบ
- ไม่มีคอลเลกชันอื่นในโค้ด runtime ปัจจุบัน (backup.html อ่าน/เขียนเฉพาะ songs, settings, userData).
- `karaoke_syncs` มีใน rules เป้าหมายเฟส 5 แต่ไม่พบการเรียกใช้ในโค้ด v19.4.0 (คงไว้ตามคำสั่ง).

## 2) จุดที่เรียก Firestore (ไฟล์:บรรทัดโดยประมาณ)

> หมายเหตุ: เลขบรรทัดอ้างอิงจากไฟล์ปัจจุบันใน workspace (อาจขยับเล็กน้อยเมื่อแก้ไฟล์อื่น)

### `js/config.js`
- 24: สร้าง `songsCollection = collection(db, 'songs')`
- 10-18: Firebase config hardcode (โปรเจกต์ `musix-syn`)
- 21-23: `initializeApp/getFirestore/getAuth` (ไม่มี emulator)

### `js/library.js`
- 42: `getDocs(songsCollection)` — โหลดเพลงทั้งหมด
- 299: `updateDoc(doc(db,"songs", editingSongId), {...})` — แก้เพลง (ไม่แตะ sync/stats)
- 301: `addDoc(songsCollection, {...})` — เพิ่มเพลง
- 312: `deleteDoc(doc(db,"songs", id))` — ลบเพลง
- 326-362: `backfillSongPlays()` — `getDocs(songsCollection)`, `updateDoc` เติม field, `getDocs(collection(db,'userData'))` อ่านรวม, `updateDoc(... increment(...))` seed

### `js/player.js`
- 639-699: `saveTimestampsToFirebase(updateLyricsText=false)` — `updateDoc(doc(db,"songs",currentSongId), payload)` (payload = timestamps/singers/overlapEnds หรือ covers; อาจมี lyrics)
- อ่าน state จาก `window.songs/currentSongId/currentCoverIndex/ytPlayer` โดยตรง

### `js/singerColors.js`
- 8: `colorDocRef = doc(db,'settings','singerColors')`
- 11: `getDoc(colorDocRef)` โหลด
- 24: `setDoc(colorDocRef, defaultColors)` สร้าง default ถ้าไม่มี
- 95: `setDoc(colorDocRef, newColorsDict, { merge:true })` บันทึกสี

### `js/discord-presence.js`
- 35: `getDoc(doc(db,'settings','discord'))` โหลดตั้งค่า
- 364: `setDoc(doc(db,'settings','discord'), {...}, {merge:true})` บันทึก (admin)

### `js/userdata.js`
- 61: `getDoc(userDataDocRef())` โหลด queue/playlists/stats? (โหลด queue+playlists จากเอกสารเดียวกัน)
- 105: `setDoc(ref, { queue }, { merge:true })` บันทึกคิว
- 119: `setDoc(ref, { playlists }, { merge:true })` บันทึกเพลย์ลิสต์

### `js/stats.js`
- 109: `getDoc(ref)` โหลด stats
- 149: `setDoc(ref, { stats: payload }, { merge:true })` บันทึก stats
- 164: `updateDoc(doc(db,'songs',songId), { plays/seconds: increment(...) })` นับยอดวิว/วินาทีสาธารณะ

### `backup.html` (inline module)
- อ่าน: `getDocs(collection(db,'songs'))`, `getDocs(collection(db,'settings'))` (fallback `getDoc` singerColors/discord), `getDocs(collection(db,'userData'))` (fallback `getDoc` ตัวเอง)
- เขียน: `setDoc(doc(db,"songs",id), songData)`, `setDoc(doc(db,"settings",docId), docData)`, `setDoc(doc(db,"userData",uid), uData, {merge:true})`
- มี whitelist localStorage keys (`APP_LOCAL_STORAGE_KEYS`) และ export/import เป็น JSON

### `extension/background.js`
- อ่านอย่างเดียวผ่าน Firestore REST: `GET https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/songs?pageSize=500&key=${API_KEY}` (ไม่มี SDK)

## 3) จุดที่อ้าง `window.isAdmin` / `ALLOWED_EMAILS`

### แหล่งกำหนดสิทธิ์ (client)
- `js/config.js`: export `ALLOWED_EMAILS = ["sashikiwa@gmail.com", "panupong.bb27115@gmail.com"]`
- `js/main.js`: import `ALLOWED_EMAILS`; ตั้ง `window.isAdmin = user && ALLOWED_EMAILS.includes(user.email)` ใน `onAuthStateChanged`; ใช้ซ่อน/แสดงปุ่ม add/sync/sidebar admin; ส่งให้ `initializeSingerColors` ผ่าน flow ปกติ
- `index.html`: ปุ่ม `#btnAddSong`, `#btnDockAdminSync`, `#sidebarAdminSection` ถูกซ่อนเริ่มต้นและเปิดด้วย main.js

### จุดเช็คฝั่ง UI/logic
- `js/library.js`: `openAddView/editSong/saveSong/deleteSong/backfillSongPlays` guard ด้วย `window.isAdmin`
- `js/player.js`: guard ใน `saveTimestampsToFirebase`, `renderTimestampEditor` (ทำ input readonly/ซ่อนปุ่มถ้าไม่ใช่ admin), `nextLyric/prevLyric/resetSync` ส่วนเขียนเวลา, `startCalibration` UI path ใช้ร่วม admin
- `js/sync-hotkeys.js`: `canHandle()` ต้องเป็น admin + มี currentSongId + sync panel เปิด
- `js/ui-shell.js`: `toggleSyncPanel()` guard admin
- `js/discord-presence.js`: แสดง admin section ใน sheet ตั้งค่าเมื่อ `window.isAdmin` (แต่การบันทึกจริงพึ่ง Firestore rules)
- `js/home.js`: แสดง badge แอดมินในหน้าโปรไฟล์
- `backup.html`: มี `ALLOWED_EMAILS` ของตัวเอง + ตรวจ `isAdmin` ก่อน export/import

### ฝั่ง rules (ความจริงเรื่องสิทธิ์)
- ไม่มี `firestore.rules` ใน checkout นี้ (มีเฉพาะเป้าหมายในคำสั่งเฟส 5). ต้องตรวจ rules จริงบน Firebase Console ก่อนแตะข้อมูล production.

## 4) Global ที่ฟีเจอร์แอดมินพึ่ง (ต้องรู้ตอนแยก admin)

จาก `js/player.js`:
- `window.songs` (array เพลงทั้งหมด), `window.currentSongId`, `window.currentCoverIndex`
- `window.currentLyricsArray`, `window.currentLyricIndex`, `window.currentLyricIndices`
- `window.ytPlayer`, `window.isYTApiReady`, `window.syncInterval`
- `window.editingSongId` (ใช้โดย library editor modal)
- ฟังก์ชัน/สถานะ: `getActiveTimestamps/Singers/OverlapEnds`, `renderTimestampEditor`, `renderLyricsToContainer`, `updateLyricDisplay`, `nextLyric/prevLyric/resetSync/saveTimestampsToFirebase`, `startCalibration`, `lyricManualOverride`, `isShuffleEnabled`, `currentUser`, `isLoggedIn`, `isAdmin`

จาก `js/library.js`:
- `window.songs`, `window.currentFilter`, `window.songSort`, `window.currentCoversDraft`
- globals ฟังก์ชัน: `fetchSongs/renderSongList/openAddView/editSong/saveSong/deleteSong/backfillSongPlays/addCoverInput/removeCoverInput/renderCoverInputs`

จาก `js/singerColors.js`:
- `window.SINGER_COLORS`, `window.openSingerColorManager`, `window.colorManagerWin`

จาก `js/ui-shell.js` / `index.html`:
- `window.wm` (view manager/modal), `window.openSheet/closeSheet/openSheetEl/closeSheetEl`
- DOM ids ที่ editor/sync พึ่ง: `syncPanel`, `timestampList`, `youtubePlayer`, `content-player`, `lyricsContainer`, `npTrackTitle` ฯลฯ

จาก `js/config.js`:
- `window.db`, `window.setDoc`, `window.getDoc` (backward compat)

Shared/admin ใหม่ต้องไม่พึ่ง globals เหล่านี้ข้ามหน้า (admin แยกหน้า) ยกเว้นค่าที่ตั้งใจ export.

## 5) ฟังก์ชันแอดมินที่ต้องย้าย/อ้างอิง

### `js/library.js`
- โหลด/แสดง: `fetchSongs`, `renderSongList`, `filterSongs/filterByArtist/clearArtistFilter/updateArtistFilterBanner`, `setSongSort`
- CRUD admin: `openAddView`, `editSong`, `saveSong`, `deleteSong`
- covers draft: `renderCoverInputs`, `addCoverInput`, `removeCoverInput`, `currentCoversDraft`
- เครื่องมือ: `backfillSongPlays`
- helper UI: `updateArtistSuggestions`

### `js/player.js` (ส่วน sync/admin)
- timestamp/overlap model: `getActiveTimestamps/getActiveSingers/getOverlapEnds/getOverlapTarget/getLyricEndTime/getActiveLyricIndexes`
- save/sync: `saveTimestampsToFirebase(updateLyricsText)`, `nextLyric`, `prevLyric`, `resetSync`
- editor UI: `renderTimestampEditor`, `addLyricLine`, `renderTimestampEditor` สร้าง input เวลา/นักร้อง/overlap + ปุ่มลบ/เพิ่ม/เพลง
- calibration: `startCalibration` (วัด latency แล้วเก็บ `localStorage.admin_audio_offset`), ค่า offset ใช้ใน `nextLyric`
- render lyrics/sync display: `renderLyricsToContainer`, `updateLyricDisplay`, `syncTimestampEditorUI`, `scrollLyricsToLine`
- YouTube/player lifecycle: `onYouTubeIframeAPIReady`, `playSong`, `onPlayerStateChange` (มี logic เล่นต่อ/คิว/นับสถิติผสมอยู่ - ห้ามย้ายไป admin แบบปนผู้ฟัง)

### `js/sync-hotkeys.js`
- คีย์ลัดซิงค์ (Space/Arrow/Backspace/Esc) ทำงานเมื่อ admin + sync panel เปิด + ไม่ focus input/contentEditable; กันชนกับ calibrate overlay

### `js/singerColors.js`
- `initializeSingerColors(db)`, `openSingerColorManager(db)`, `blendColors`
- เก็บสีที่ `settings/singerColors`

### `js/discord-presence.js`
- ฝั่งผู้ใช้: Media Session + presence update/clear + bridge status
- ฝั่งแอดมิน: ฟอร์มตั้งค่า `settings/discord` (`clientId`, `downloadUrl`) ใน `openDiscordSheet()`
- ต้องแยกเฉพาะส่วนตั้งค่า admin ไปหน้า admin แต่ห้ามทำให้ presence ฝั่งผู้ฟังพัง

### `backup.html`
- export/import JSON (songs/settings/userData/localStorage) + login admin + เลือกหมวด
- ต้องย้ายเป็น admin view + service; ตัด userData ทั้งหมดออกตามโจทย์; redirect ไฟล์เก่า

## 6) กฎแยกท่อนเนื้อเพลง (ต้องคงพฤติกรรม)

จาก `js/player.js`:
- ตอนเล่น: `window.currentLyricsArray = song.lyrics.split(/\n\s*\n/);`
- ตอน render: แต่ละท่อน `trim()`; ถ้าเป็น `[ดนตรี]` แสดงแบบ instrumental; ไม่ใช่则 split บรรทัดด้วย `\n` แล้วกรองบรรทัดว่าง (`filter(l => l.trim() !== '')`)
- บรรทัดในท่อนรองรับรูปแบบ `main || sub` (dual lyric)

`shared/lyrics.js` ต้องให้ผลเทียบเท่าพฤติกรรมนี้ (parseLyrics คืน blocks โดยใช้กฎเดียวกัน).

## 7) ข้อจำกัด/ความเสี่ยงที่พบตั้งแต่ Phase 0

- workspace **ไม่ใช่ git repo** และไม่มี `docs/` เดิม, ไม่มี `admin/`, ไม่มี `firestore.rules` เดิม: ทำตามคำสั่งได้แต่ commit git จะทำไม่ได้ถ้าไม่ init (และ AGENTS ห้าม init เอง) — ต้องรายงาน.
- `backup.html` มี `ALLOWED_EMAILS` hardcode ซ้ำ; extension มี Firebase config ซ้ำ.
- โค้ด admin ใน player/library ผูก global/window และ DOM ของหน้า player หนักมาก; การย้ายต้องคัดลอกพฤติกรรมเป็นโมดูลใหม่ ไม่ import ของเดิม.
- `saveTimestampsToFirebase` ใน player เขียนทับ `covers` ทั้งก้อนเมื่อแก้ cover; admin service ใหม่ต้องระวังไม่ทำให้ฟิลด์ cover หาย และต้องไม่แตะ plays/seconds.
- ไม่มี test runner; เทสต์เฟส 1 จะทำเป็น Node script แบบง่าย (ไม่แตะโปรดักชัน).
- การทดสอบ Firestore กับ Emulator ไม่ได้ยืนยันในเครื่องนี้ (ไม่ได้เห็น firebase CLI/config). ถ้าใช้ไม่ได้จะทำ mock tests และบันทึกตามกติกา.
