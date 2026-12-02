/* Firestore xavfsizlik qoidalari testi. Emulyator kerak:
   npx firebase-tools emulators:exec --only firestore --project demo-yogoch "RULES=1 npx vitest run tests/rules.test.ts"
   (GitHub Actions'da avtomatik ishlaydi) */
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc, serverTimestamp, collection, getDocs } from 'firebase/firestore';
import { readFileSync } from 'node:fs';

let env: RulesTestEnvironment;
const now = Date.now();
const base = (id: string, by: string, dev = 'd1') => ({ id, at: now, v: now, by, dev, sv: serverTimestamp() });

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-yogoch', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  // tayyor holat: egasi (owner1), sotuvchi (seller1), arrachi (sawyer1), to‘xtatilgan (blocked1)
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, 'meta/owner'), { uid: 'owner1', at: now });
    for (const [uid, role, active] of [['owner1', 'egasi', true], ['seller1', 'sotuvchi', true], ['sawyer1', 'arrachi', true], ['blocked1', 'sotuvchi', false], ['newbie', 'sotuvchi', true]] as const) {
      await setDoc(doc(db, 'users', uid), { id: uid, name: uid, login: uid, role, active, at: now, v: now, by: 'owner1', dev: 'd1' });
    }
    for (const uid of ['owner1', 'seller1', 'sawyer1', 'blocked1']) await setDoc(doc(db, 'devices', `${uid}_d1`), { id: `${uid}_d1`, uid, devId: 'd1', ok: true, at: now, v: now, by: uid, dev: 'd1' });
    await setDoc(doc(db, 'devices', 'newbie_d1'), { id: 'newbie_d1', uid: 'newbie', devId: 'd1', ok: false, at: now, v: now, by: 'newbie', dev: 'd1' });
    await setDoc(doc(db, 'sales', 's1'), { id: 's1', at: now, v: now, by: 'seller1', dev: 'd1', total: 100, debt: 0, cur: 'UZS', items: [], pays: [] });
  });
});
const as = (uid: string | null) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
const sale = (id: string, by: string, dev = 'd1') => ({ ...base(id, by, dev), clientId: null, items: [], cur: 'UZS', total: 1000, discount: 0, rate100: 1279000, pays: [{ method: 'naqd', amt: 1000 }], debt: 0 });

describe.runIf(process.env.RULES)('Firestore qoidalari', () => {
  it('kirmagan foydalanuvchi hech narsani o‘qiy olmaydi', async () => {
    await assertFails(getDoc(doc(as(null), 'sales/s1')));
    await assertFails(getDocs(collection(as(null), 'clients')));
  });
  it('sotuvchi sotuv qo‘sha oladi, boshqa nomidan emas', async () => {
    await assertSucceeds(setDoc(doc(as('seller1'), 'sales/s2'), sale('s2', 'seller1')));
    await assertFails(setDoc(doc(as('seller1'), 'sales/s3'), sale('s3', 'owner1')));
  });
  it('tasdiqlanmagan qurilmadan yozib bo‘lmaydi', async () => {
    await assertFails(setDoc(doc(as('newbie'), 'sales/s4'), sale('s4', 'newbie')));
    await assertFails(setDoc(doc(as('seller1'), 'sales/s5'), sale('s5', 'seller1', 'boshqa')));
  });
  it('to‘xtatilgan foydalanuvchi o‘qiy va yoza olmaydi', async () => {
    await assertFails(getDoc(doc(as('blocked1'), 'sales/s1')));
    await assertFails(setDoc(doc(as('blocked1'), 'sales/s6'), sale('s6', 'blocked1')));
  });
  it('arrachi sotuvni ko‘ra olmaydi va yoza olmaydi', async () => {
    await assertFails(getDoc(doc(as('sawyer1'), 'sales/s1')));
    await assertFails(setDoc(doc(as('sawyer1'), 'sales/s7'), sale('s7', 'sawyer1')));
    await assertSucceeds(setDoc(doc(as('sawyer1'), 'outputs/o1'), { ...base('o1', 'sawyer1'), batchId: 'b1', machineId: 'm1', productId: 'p1', dona: 10, vol: 1, workers: [] }));
  });
  it('moliyaviy yozuv o‘zgartirilmaydi va o‘chirilmaydi, faqat sabab bilan bekor qilinadi', async () => {
    await assertFails(updateDoc(doc(as('owner1'), 'sales/s1'), { total: 1, v: now + 1, sv: serverTimestamp() }));
    await assertFails(deleteDoc(doc(as('owner1'), 'sales/s1')));
    await assertFails(updateDoc(doc(as('seller1'), 'sales/s1'), { void: true, voidReason: 'x', v: now + 1, sv: serverTimestamp(), dev: 'd1' }));
    await assertFails(updateDoc(doc(as('owner1'), 'sales/s1'), { void: true, voidReason: '', v: now + 1, sv: serverTimestamp(), dev: 'd1' }));
    await assertSucceeds(updateDoc(doc(as('owner1'), 'sales/s1'), { void: true, voidBy: 'owner1', voidAt: now, voidReason: 'xato kiritilgan', v: now + 1, sv: serverTimestamp(), dev: 'd1' }));
  });
  it('ikkinchi egasi bo‘lib bo‘lmaydi', async () => {
    await assertFails(setDoc(doc(as('hacker'), 'meta/owner'), { uid: 'hacker', at: now }));
    await assertFails(setDoc(doc(as('hacker'), 'users/hacker'), { ...base('hacker', 'hacker'), name: 'h', login: 'h', role: 'egasi', active: true }));
    await assertFails(setDoc(doc(as('owner1'), 'users/x2'), { ...base('x2', 'owner1'), name: 'x', login: 'x', role: 'egasi', active: true }));
    await assertSucceeds(setDoc(doc(as('owner1'), 'users/x3'), { ...base('x3', 'owner1'), name: 'x', login: 'x', role: 'sotuvchi', active: true }));
  });
  it('qurilmani faqat egasi tasdiqlaydi', async () => {
    await assertFails(updateDoc(doc(as('newbie'), 'devices/newbie_d1'), { ok: true, v: now + 1, sv: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('newbie'), 'devices/newbie_d1'), { lastSeen: now, v: now + 1, sv: serverTimestamp() }));
    await assertFails(setDoc(doc(as('seller1'), 'devices/seller1_d9'), { ...base('seller1_d9', 'seller1', 'd9'), uid: 'seller1', devId: 'd9', ok: true }));
    await assertSucceeds(setDoc(doc(as('seller1'), 'devices/seller1_d9'), { ...base('seller1_d9', 'seller1', 'd9'), uid: 'seller1', devId: 'd9', ok: false }));
    await assertSucceeds(updateDoc(doc(as('owner1'), 'devices/newbie_d1'), { ok: true, v: now + 2, sv: serverTimestamp() }));
  });
  it('rolni faqat egasi o‘zgartiradi', async () => {
    await assertFails(updateDoc(doc(as('seller1'), 'users/seller1'), { role: 'menejer', v: now + 1, sv: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('owner1'), 'users/seller1'), { role: 'menejer', v: now + 1, sv: serverTimestamp() }));
  });
  it('buyruq va andozani faqat rahbar beradi; arrachi ko‘radi va buyruq bo‘yicha partiya ochadi', async () => {
    const order = (id: string, by: string) => ({ ...base(id, by), loadId: 'l1', inVol: 520_000_000, workers: [], lines: [{ productId: 'p1', dona: 9, vol: 202_500_000, unit: 'm3', qty: 202_500_000 }], status: 'open', note: '' });
    await assertFails(setDoc(doc(as('sawyer1'), 'orders/or1'), order('or1', 'sawyer1')));
    await assertFails(setDoc(doc(as('seller1'), 'orders/or1'), order('or1', 'seller1')));
    await assertSucceeds(setDoc(doc(as('owner1'), 'orders/or1'), order('or1', 'owner1')));
    await assertSucceeds(getDoc(doc(as('sawyer1'), 'orders/or1')));
    await assertFails(updateDoc(doc(as('sawyer1'), 'orders/or1'), { status: 'done', v: now + 1, sv: serverTimestamp(), dev: 'd1' }));
    await assertSucceeds(updateDoc(doc(as('owner1'), 'orders/or1'), { status: 'done', v: now + 1, sv: serverTimestamp(), dev: 'd1' }));
    await assertFails(deleteDoc(doc(as('owner1'), 'orders/or1')));
    await assertFails(setDoc(doc(as('sawyer1'), 'recipes/rc1'), { ...base('rc1', 'sawyer1'), name: 'x', outs: [], active: true }));
    await assertSucceeds(setDoc(doc(as('owner1'), 'recipes/rc1'), { ...base('rc1', 'owner1'), name: 'x', outs: [], active: true }));
    await assertSucceeds(getDoc(doc(as('sawyer1'), 'recipes/rc1')));
    await assertSucceeds(setDoc(doc(as('sawyer1'), 'batches/bo1'), { ...base('bo1', 'sawyer1'), loadId: 'l1', machineId: 'm1', workers: [], rows: [], count: 1, vol: 1, status: 'open', orderId: 'or1' }));
  });
  it('sozlama va kursni faqat rahbar yozadi', async () => {
    await assertFails(setDoc(doc(as('seller1'), 'rates/r1'), { ...base('r1', 'seller1'), rate100: 1 }));
    await assertSucceeds(setDoc(doc(as('owner1'), 'rates/r1'), { ...base('r1', 'owner1'), rate100: 1279000 }));
  });
  it('sinov rejimi: faqat egasi, faqat tozalash vaqtidan oldingi yozuvni o‘chiradi; haqiqiy ishdan keyin o‘zgarmaydi', async () => {
    const T = now + 1000;
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'settings/main'), { id: 'main', at: now, v: now, by: 'owner1', dev: 'd1', brandName: 'X', resetAt: T });
      await setDoc(doc(db, 'users/man1'), { id: 'man1', name: 'm', login: 'm', role: 'menejer', active: true, at: now, v: now, by: 'owner1', dev: 'd1' });
      await setDoc(doc(db, 'devices/man1_d1'), { id: 'man1_d1', uid: 'man1', devId: 'd1', ok: true, at: now, v: now, by: 'man1', dev: 'd1' });
      await setDoc(doc(db, 'sales/old'), { id: 'old', at: now, v: now, ct: T - 1, by: 'seller1', dev: 'd1', total: 1 });
      await setDoc(doc(db, 'sales/new'), { id: 'new', at: now, v: now, ct: T + 1, by: 'seller1', dev: 'd1', total: 1 });
    });
    await assertFails(deleteDoc(doc(as('seller1'), 'sales/old')));      // sotuvchi o‘chira olmaydi
    await assertFails(deleteDoc(doc(as('man1'), 'sales/old')));         // menejer ham
    await assertFails(deleteDoc(doc(as('owner1'), 'sales/new')));       // tozalashdan keyingi yozuv o‘chirilmaydi
    await assertSucceeds(deleteDoc(doc(as('owner1'), 'sales/old')));    // sinov yozuvi — o‘chiriladi
    await assertFails(deleteDoc(doc(as('owner1'), 'settings/main')));
    // menejer tozalash va haqiqiy ish vaqtini o‘zgartira olmaydi
    await assertSucceeds(updateDoc(doc(as('man1'), 'settings/main'), { brandName: 'Z', v: now + 1, dev: 'd1', sv: serverTimestamp() }));   // oddiy sozlamani o‘zgartira oladi
    await assertFails(updateDoc(doc(as('man1'), 'settings/main'), { resetAt: T + 5, v: now + 1, dev: 'd1', sv: serverTimestamp() }));
    // egasi haqiqiy ishni boshlaydi
    await assertSucceeds(updateDoc(doc(as('owner1'), 'settings/main'), { resetAt: T + 5, liveAt: T + 5, v: now + 2, dev: 'd1', sv: serverTimestamp() }));
    // shundan keyin egasi ham orqaga qaytara olmaydi
    await assertFails(updateDoc(doc(as('owner1'), 'settings/main'), { resetAt: T + 99, v: now + 3, dev: 'd1', sv: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('owner1'), 'settings/main'), { liveAt: 0, v: now + 3, dev: 'd1', sv: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('owner1'), 'settings/main'), { brandName: 'Y', v: now + 4, dev: 'd1', sv: serverTimestamp() }));
  });
  it('dasturchi: qayta ishga tushirishni har doim qila oladi (haqiqiy ishdan keyin ham), foydalanuvchi ocha olmaydi', async () => {
    const T = now + 1000;
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'settings/main'), { id: 'main', at: now, v: now, by: 'owner1', dev: 'd1', brandName: 'X', resetAt: T, liveAt: T });
      await setDoc(doc(db, 'users/dev1'), { id: 'dev1', name: 'd', login: 'd', role: 'dasturchi', active: true, at: now, v: now, by: 'owner1', dev: 'd1' });
      await setDoc(doc(db, 'devices/dev1_d1'), { id: 'dev1_d1', uid: 'dev1', devId: 'd1', ok: true, at: now, v: now, by: 'dev1', dev: 'd1' });
      await setDoc(doc(db, 'sales/a'), { id: 'a', at: now, v: now, ct: T + 10, by: 'seller1', dev: 'd1', total: 1 });
    });
    // egasi haqiqiy ishdan keyin qayta ishga tushira olmaydi
    await assertFails(updateDoc(doc(as('owner1'), 'settings/main'), { resetAt: T + 50, liveAt: T + 50, v: now + 1, dev: 'd1', sv: serverTimestamp() }));
    await assertFails(deleteDoc(doc(as('dev1'), 'sales/a')));        // hali qayta ishga tushirilmagan: yozuv yangi
    // dasturchi — har doim (sinov rejimiga qaytarish ham)
    await assertSucceeds(updateDoc(doc(as('dev1'), 'settings/main'), { resetAt: T + 50, liveAt: 0, v: now + 2, dev: 'd1', sv: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(as('dev1'), 'sales/a')));     // qayta ishga tushirishdan oldingi yozuv o‘chadi
    await assertSucceeds(getDocs(collection(as('dev1'), 'sales')));
    await assertFails(setDoc(doc(as('dev1'), 'users/x1'), { id: 'x1', name: 'x', login: 'x', role: 'sotuvchi', active: true, at: now, v: now, by: 'dev1', dev: 'd1', sv: serverTimestamp() }));
    await assertFails(setDoc(doc(as('seller1'), 'standards/s1'), { ...base('s1', 'seller1'), name: 'x', l: 0, w: 0, t: 0, outs: [], active: true }));
    await assertSucceeds(setDoc(doc(as('sawyer1'), 'standards/s2'), { ...base('s2', 'sawyer1'), name: 'x', l: 6000, w: 150, t: 150, outs: [], active: true }));
  });
});
