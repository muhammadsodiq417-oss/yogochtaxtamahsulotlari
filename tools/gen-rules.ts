/* Firestore xavfsizlik qoidalarini perm.ts dagi rollardan yaratish (ilova va server bir xil qoidaga amal qiladi).
   Ishga tushirish: npx vite-node tools/gen-rules.ts */
import { writeFileSync } from 'node:fs';
import { READ, WRITE, MUTABLE } from '../src/data/perm';
import { COLS, type Col } from '../src/data/types';

const list = (r: string[]) => '[' + r.map((x) => `'${x}'`).join(', ') + ']';
const VOID_KEYS = "['void', 'voidBy', 'voidAt', 'voidReason', 'v', 'editedBy', 'editedByName', 'editedAt', 'dev', 'sv']";
const SPECIAL: Col[] = ['users', 'devices'];

let body = '';
for (const c of COLS) {
  if (SPECIAL.includes(c)) continue;
  const mutable = MUTABLE.includes(c);
  const isSettings = c === 'settings';
  body += `
    match /${c}/{id} {
      allow read: if hasRole(${list(READ[c])});
      allow create: if hasRole(${list(WRITE[c])}) && devOk() && stampedCreate(id);
      allow update: if devOk() && stampedUpdate(id) && (${mutable ? `hasRole(${list(WRITE[c])})` : `hasRole(['egasi', 'menejer', 'dasturchi']) && onlyVoid()`})${isSettings ? ' && resetGuard()' : ''};
      allow delete: if ${isSettings ? 'false' : 'testDelete()'};
    }`;
}

const rules = `rules_version = '2';
// Avtomatik yaratilgan: tools/gen-rules.ts (qo‘lda o‘zgartirmang)
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() { return request.auth != null; }
    function userPath() { return /databases/$(database)/documents/users/$(request.auth.uid); }
    function me() { return get(userPath()).data; }
    function active() { return signedIn() && exists(userPath()) && me().active == true && me().get('del', false) != true; }
    function hasRole(rs) { return active() && me().role in rs; }
    function devPath() { return /databases/$(database)/documents/devices/$(request.auth.uid + '_' + request.resource.data.dev); }
    // Yozuv faqat egasi tasdiqlagan qurilmadan
    function devOk() { return request.resource.data.dev is string && exists(devPath()) && get(devPath()).data.ok == true && get(devPath()).data.uid == request.auth.uid; }
    function stampedCreate(id) {
      return request.resource.data.id == id && (request.resource.data.by == request.auth.uid || me().role == 'egasi')
        && request.resource.data.at is number && request.resource.data.v is number && request.resource.data.sv == request.time;
    }
    function stampedUpdate(id) {
      return request.resource.data.id == id && request.resource.data.id == resource.data.id && request.resource.data.by == resource.data.by
        && request.resource.data.sv == request.time && request.resource.data.v is number;
    }
    // Qayta ishga tushirish: egasi yoki dasturchi "qayta ishga tushirish" vaqtidan (resetAt) oldin yaratilgan yozuvlarnigina o‘chira oladi.
    // Egasi buni 1 marta qiladi (liveAt = 0 bo‘lganda); haqiqiy ish boshlangach (liveAt) faqat dasturchi o‘zgartira oladi.
    function resetAt() { return get(/databases/$(database)/documents/settings/main).data.get('resetAt', 0); }
    function testDelete() { return hasRole(['egasi', 'dasturchi']) && resource.data.get('ct', 0) < resetAt(); }
    function resetGuard() {
      return (request.resource.data.get('resetAt', 0) == resource.data.get('resetAt', 0) && request.resource.data.get('liveAt', 0) == resource.data.get('liveAt', 0))
        || (hasRole(['egasi']) && resource.data.get('liveAt', 0) == 0)
        || hasRole(['dasturchi']);
    }
    // Moliyaviy yozuv o‘zgartirilmaydi: faqat sabab bilan bekor qilinadi
    function onlyVoid() {
      return request.resource.data.diff(resource.data).affectedKeys().hasOnly(${VOID_KEYS})
        && request.resource.data.void == true && request.resource.data.voidReason is string && request.resource.data.voidReason.size() > 0;
    }

    // Egasi faqat bitta: birinchi ro‘yxatdan o‘tgan egallaydi
    match /meta/owner {
      allow get: if true;
      allow create: if signedIn() && request.resource.data.uid == request.auth.uid && request.resource.data.keys().hasOnly(['uid', 'at']);
      allow update, delete: if false;
    }

    match /users/{uid} {
      allow read: if active() || (signedIn() && request.auth.uid == uid);
      allow create: if signedIn() && request.resource.data.id == uid && request.resource.data.sv == request.time && (
        (request.auth.uid == uid && request.resource.data.role == 'egasi' && request.resource.data.active == true
          && get(/databases/$(database)/documents/meta/owner).data.uid == uid)
        || (hasRole(['egasi']) && request.resource.data.role != 'egasi')
      );
      allow update: if hasRole(['egasi']) && request.resource.data.sv == request.time && request.resource.data.id == uid
        && (resource.data.role != 'egasi' ? request.resource.data.role != 'egasi' : (request.resource.data.role == 'egasi' && request.resource.data.active == true && request.auth.uid == uid));
      allow delete: if false;
    }

    match /devices/{id} {
      allow read: if active();
      // Qurilma o‘zini ro‘yxatga qo‘yadi; tasdiqni faqat egasi beradi
      allow create: if active() && id == request.auth.uid + '_' + request.resource.data.devId && request.resource.data.uid == request.auth.uid
        && request.resource.data.sv == request.time && (request.resource.data.ok == false || me().role == 'egasi');
      allow update: if active() && request.resource.data.sv == request.time && request.resource.data.uid == resource.data.uid && (
        (me().role == 'egasi')
        || (resource.data.uid == request.auth.uid && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['lastSeen', 'v', 'sv', 'dev', 'editedBy', 'editedByName', 'editedAt']))
      );
      allow delete: if false;
    }
${body}
  }
}
`;
writeFileSync('firestore.rules', rules);
console.log('firestore.rules yozildi:', COLS.length, 'to‘plam');
