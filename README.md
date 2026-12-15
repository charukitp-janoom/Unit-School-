# UnitSchool 2.0

ระบบเรียนรู้และทดสอบความรู้สำหรับหน่วยทหาร ผ่าน LINE LIFF และ Google Apps Script

- รองรับนายทหาร นายสิบ พลทหาร แยกตำแหน่ง สังกัด และหลักสูตร
- ตั้งค่าชื่อหน่วย ตรา สี รายการลงทะเบียน แบบทดสอบ อันดับ และเมนูได้
- สอบซ้ำได้ เก็บคะแนนสูงสุด และให้เหรียญเฉพาะผลงานที่เพิ่มขึ้น
- ยืนยันตัวตนด้วย LINE ID token และ session ผู้ดูแล
- คิดคะแนนเกมและเวลาสอบสดที่เซิร์ฟเวอร์ ป้องกันการส่งผลหรือรับเหรียญซ้ำ

## อัปเดตระบบ

อ่าน [คู่มืออัปเดตภาษาไทย](DEPLOY-TH.md) ก่อนใช้งาน ต้องอัปเดต backend และ LIFF ให้เป็นชุดเดียวกัน

1. สำรอง Google Sheet และ deployment เดิม
2. เพิ่ม/แทนที่ Apps Script ทั้ง `Code.gs`, `SystemCore.gs`, `AdminData.gs`, `GameSecurity.gs`
3. ตั้ง `LINE_LOGIN_CHANNEL_ID`, รหัสผู้ดูแลที่ปลอดภัย และ `openid` scope ของ LIFF ตามคู่มือ
4. อัปโหลด HTML ทั้ง 13 หน้าและ `unit-school-client.js` ไว้ด้วยกัน
5. หากใช้ LINE webhook ให้ติดตั้ง [relay ตรวจลายเซ็น](relay/line-webhook-worker.mjs) และตั้ง secret ตามคู่มือ

ไม่มี credentials หรือข้อมูลกำลังพลจริงรวมอยู่ใน repo ตั้ง Script Properties และ Worker secrets ในบริการปลายทางเท่านั้น

## ทดสอบ

ใช้ Node.js 22 ขึ้นไป:

```sh
node --test tests/*.test.js
```

ชุดทดสอบจำลอง Google Apps Script และ LINE ไม่เรียกบริการจริง ส่วน `tests/browser-smoke.cjs` ต้องมี Playwright และ Chrome และไม่ถูกรันใน CI นี้

การทดสอบในเครื่องไม่ใช่การยืนยันว่า Google Apps Script, LIFF หรือ webhook ที่เผยแพร่ทำงานแล้ว ต้องตรวจรับหลัง deploy ตามคู่มือ
