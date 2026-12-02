/* Sinov rejimi va dasturni qayta ishga tushirish.
   - Bitta tugma: "Qayta ishga tushirish". Egasi — 1 marta (sinovdan haqiqiy ishga o‘tadi, keyin o‘zgartira olmaydi),
     dasturchi — har doim (haqiqiy ishga yoki yana sinov rejimiga). Oldin zaxira fayli yuklab olinadi.
   - Namuna ma’lumotlari (demo: true) qaysi bo‘limda bo‘lmasin har doim o‘chadi.
   - Haqiqiy ish boshlanmaguncha (settings.liveAt yo‘q) ilova SINOV REJIMIda: hamma qurilmada ogohlantirish chiqadi.
   - Egasi "Sinov ma’lumotlarini tozalash" qiladi: settings.resetAt = hozir, resetCols = tozalanadigan to‘plamlar.
     Har bir qurilma shu vaqtdan oldin yaratilgan yozuvlarni o‘zidan o‘chiradi; serverdan kelsa ham qabul qilmaydi.
     Egasining qurilmasi ularni serverdan ham o‘chiradi (server qoidasi: faqat egasi, faqat resetAt dan oldingi yozuvlar).
   - "Haqiqiy ishni boshlash" — xuddi shunday tozalash + liveAt. Shundan keyin resetAt/liveAt o‘zgarmaydi (server qoidasi),
     ya’ni haqiqiy ma’lumotni hech kim o‘chira olmaydi. */
import { effect } from '@preact/signals';
import { db, purge, put, update, setDropFilter, metaGet, metaSet, DEMO_COLS } from './store';
import { logEvent, isServer, role } from './auth';
import { canRestart } from './perm';
import { getFb } from './sync';
import { currentRate } from '../domain/calc';
import type { Col, Settings } from './types';

/** Har doim tozalanadigan amallar */
export const RESET_ALWAYS: Col[] = ['loads', 'batches', 'outputs', 'sales', 'returns', 'receipts', 'clientPays', 'supplierPays', 'expenses', 'attendance', 'salaryPays', 'adjusts', 'transfers', 'cashCounts', 'audits', 'issues', 'orders', 'log', 'rates'];
/** Tanlab tozalanadigan ma’lumotnomalar */
export const RESET_OPTIONAL: { key: string; label: string; cols: Col[]; def: boolean }[] = [
  { key: 'clients', label: 'Mijozlar', cols: ['clients'], def: true },
  { key: 'suppliers', label: 'Ta’minotchilar', cols: ['suppliers'], def: true },
  { key: 'products', label: 'Mahsulotlar', cols: ['products'], def: false },
  { key: 'employees', label: 'Hodimlar', cols: ['employees'], def: false },
  { key: 'machines', label: 'Stanoklar, andozalar va kesish standartlari', cols: ['machines', 'recipes', 'standards'], def: false },
];
export const RESET_LABEL: Partial<Record<Col, string>> = {
  loads: 'yuk', batches: 'partiya', outputs: 'tayyor mahsulot', sales: 'sotuv', returns: 'qaytarish', receipts: 'tovar kirimi', clientPays: 'mijoz to‘lovi',
  supplierPays: 'ta’minotchiga to‘lov', expenses: 'harajat', attendance: 'davomat', salaryPays: 'ish haqi to‘lovi', adjusts: 'sanoq', transfers: 'kassa amali',
  cashCounts: 'kassa sanog‘i', orders: 'buyruq', clients: 'mijoz', suppliers: 'ta’minotchi', products: 'mahsulot', employees: 'hodim', machines: 'stanok', recipes: 'andoza', standards: 'kesish standarti',
};

const main = (): Settings | undefined => db.value.settings.find((s) => s.id === 'main');
export const isLive = () => (main()?.liveAt || 0) > 0;
const old = (cols: Col[], before: number) => DEMO_COLS.flatMap((c) => (db.value[c] as any[]).filter((d) => (cols.includes(c) || d.demo) && (d.ct ?? d.at) < before).map((d) => ({ col: c, id: d.id as string })));
const dropper = (cols: Col[], at: number) => (col: Col, d: any) => at > 0 && (cols.includes(col) || !!d.demo) && (d.ct ?? d.at) < at;

/** Hamma qurilmada: sozlamadagi tozalashni qo‘llash (bir marta) */
let applying = false;
async function applyIfNeeded(s: Settings | undefined) {
  if (!s?.resetAt || !s.resetCols?.length || applying) return;
  const cols = s.resetCols as Col[], at = s.resetAt;
  setDropFilter(dropper(cols, at));
  const done = (await metaGet<number>('resetApplied')) || 0;
  if (done >= at && !old(cols, at).length) return;
  applying = true;
  try { await purge(cols, at, true); await metaSet('resetApplied', at); } finally { applying = false; }
}
let started = false;
export function startResetWatch() {
  if (started) return;
  started = true;
  effect(() => { const s = db.value.settings.find((x) => x.id === 'main'); void applyIfNeeded(s); });
}
/** Egasi yoki dasturchi qurilmasida: oldingi tozalash serverda tugamagan bo‘lsa, davom ettirish */
export async function resumeServerCleanup() {
  const s = main();
  if (!s?.resetAt) return;
  const done = (await metaGet<number>('serverCleaned')) || 0;
  if (done >= s.resetAt) return;
  await serverCleanup().catch(() => {});
}

/** Tozalanadigan yozuvlar soni (oldindan ko‘rsatish uchun) */
export function countReset(cols: Col[], before = Date.now()): { col: Col; n: number }[] {
  return DEMO_COLS.map((c) => ({ col: c, n: (db.value[c] as any[]).filter((d) => (cols.includes(c) || d.demo) && (d.ct ?? d.at) < before).length })).filter((x) => x.n > 0);
}
/** Namuna yozuvlari soni */
export const countDemo = () => DEMO_COLS.reduce((a, c) => a + (db.value[c] as any[]).filter((d) => d.demo).length, 0);

/** Serverdan sinov yozuvlarini o‘chirish: serverning o‘zidan so‘raladi (ct yoki at < resetAt). Qayta urinsa bo‘ladi. */
let cleaning = false;
export async function serverCleanup(onProgress?: (txt: string) => void): Promise<{ ok: number; fail: number } | null> {
  const s = main();
  const fb = isServer() ? getFb() : null;
  if (!fb || !s?.resetAt || !s.resetCols?.length || cleaning) return null;
  cleaning = true;
  try {
    const at = s.resetAt;
    const items: { col: string; id: string }[] = [];
    for (const col of s.resetCols) {
      const ids = new Set(await fb.oldIds(col, 'ct', at));
      if (col === 'log') for (const id of await fb.oldIds(col, 'at', at)) ids.add(id);   // eski jurnal yozuvlarida ct yo‘q
      for (const id of ids) items.push({ col, id });
    }
    // Saqlanadigan bo‘limlardagi namuna yozuvlari ham o‘chadi
    for (const col of DEMO_COLS) if (!s.resetCols.includes(col)) for (const id of await fb.demoIds(col, at)) items.push({ col, id });
    if (!items.length) { await metaSet('serverCleaned', at); return { ok: 0, fail: 0 }; }
    onProgress?.(`Serverdan o‘chirilmoqda: 0 / ${items.length}`);
    const r = await fb.deleteDocs(items, (n) => onProgress?.(`Serverdan o‘chirilmoqda: ${n} / ${items.length}`));
    if (!r.fail) await metaSet('serverCleaned', at);
    return r;
  } finally { cleaning = false; }
}

/** Qayta ishga tushirish: hamma amallar (va tanlangan ma’lumotnomalar) hamma qurilmadan va serverdan o‘chadi.
    then: 'live' — haqiqiy ish boshlanadi; 'test' — sinov rejimi davom etadi (faqat dasturchi). */
export async function doReset(opts: { keys: string[]; then: 'live' | 'test' }, onProgress?: (txt: string) => void): Promise<{ local: number; server: number; fail: number }> {
  const s = main();
  if (!s) throw new Error('Sozlama topilmadi');
  const r = role.value;
  if (!canRestart(r, isLive())) throw new Error(isLive() ? 'Haqiqiy ish boshlangan: qayta ishga tushirish faqat dasturchi orqali' : 'Qayta ishga tushirishga ruxsat yo‘q');
  const then = r === 'dasturchi' ? opts.then : 'live';
  const fb = isServer() ? getFb() : null;
  if (fb && !navigator.onLine) throw new Error('Internet kerak: qayta ishga tushirish hamma qurilma va serverga yetishi uchun');
  const rate = currentRate(db.value);
  const cols: Col[] = [...RESET_ALWAYS, ...RESET_OPTIONAL.filter((o) => opts.keys.includes(o.key)).flatMap((o) => o.cols)];
  const at = Date.now();
  onProgress?.('Sozlama saqlanmoqda…');
  await update('settings', 'main', { resetAt: at, resetCols: cols, liveAt: then === 'live' ? at : 0, restarts: (s.restarts || 0) + 1, demoAt: 0, open: undefined });
  // Serverda avval sozlama yangilanishi kerak: o‘chirish qoidasi shu vaqtga tayanadi
  if (fb) await fb.pushDoc('settings', db.value.settings.find((x) => x.id === 'main'));
  onProgress?.('Qurilmadan o‘chirilmoqda…');
  const gone = await purge(cols, at, true);
  await metaSet('resetApplied', at);
  setDropFilter(dropper(cols, at));
  const r2 = fb ? (await serverCleanup(onProgress)) || { ok: 0, fail: 0 } : { ok: 0, fail: 0 };
  // Kurs ham tozalandi — joriy kursni qayta yozamiz, aks holda ilova kurs so‘raydi
  if (rate) await put('rates', { rate100: rate, note: 'Qayta ishga tushirildi' });
  await logEvent('sinov', `Dastur qayta ishga tushirildi (${(s.restarts || 0) + 1}-marta, ${r === 'dasturchi' ? 'dasturchi' : 'egasi'}): ${gone.length} ta yozuv o‘chirildi. ${then === 'live' ? 'Haqiqiy ish boshlandi' : 'Sinov rejimi'}`);
  return { local: gone.length, server: r2.ok, fail: r2.fail };
}
