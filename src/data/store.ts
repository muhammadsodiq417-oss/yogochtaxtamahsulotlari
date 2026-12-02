/* Lokal baza: hamma ma'lumot qurilma xotirasida (IndexedDB) saqlanadi va internetsiz ishlaydi.
   Server bilan sinxronlash sync.ts da: har bir o‘zgarish "outbox" ga tushadi va serverga yuboriladi. */
import { openDB, type IDBPDatabase } from 'idb';
import { signal, batch as sbatch } from '@preact/signals';
import { COLS, type Base, type Col, type DB } from './types';

export const emptyDB = (): DB => Object.fromEntries(COLS.map((c) => [c, []])) as unknown as DB;
export const db = signal<DB>(emptyDB());
export const ready = signal(false);
export const outboxCount = signal(0);

let idb: IDBPDatabase | null = null;
let outbox: Record<string, number> = {};
let actor = { uid: 'local', name: '', dev: 'dev' };
let changeHook: (() => void) | null = null;

export const setActor = (a: { uid: string; name: string; dev: string }) => { actor = a; };
export const getActor = () => actor;
export const onLocalChange = (fn: () => void) => { changeHook = fn; };

export function uid(): string {
  const c: any = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 20);
  let s = '';
  for (let i = 0; i < 20; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)];
  return s;
}

export async function openStore(space: string): Promise<void> {
  if (idb) idb.close();
  idb = await openDB('yogoch-' + space, 1, {
    upgrade(d) {
      const s = d.createObjectStore('docs');
      s.createIndex('c', 'c');
      d.createObjectStore('meta');
    }
  });
  const all = await idb.getAll('docs');
  const next = emptyDB();
  for (const r of all) if ((next as any)[r.c]) (next as any)[r.c].push(r.d);
  for (const c of COLS) (next as any)[c].sort((a: Base, b: Base) => a.at - b.at || (a.id < b.id ? -1 : 1));
  outbox = (await idb.get('meta', 'outbox')) || {};
  sbatch(() => { db.value = next; outboxCount.value = Object.keys(outbox).length; ready.value = true; });
}

export async function metaGet<T = any>(key: string): Promise<T | undefined> { return idb ? idb.get('meta', key) : undefined; }
export async function metaSet(key: string, val: any): Promise<void> { if (idb) await idb.put('meta', val, key); }
export async function metaDel(key: string): Promise<void> { if (idb) await idb.delete('meta', key); }

function insertSorted<T extends Base>(arr: T[], doc: T): T[] {
  const i = arr.findIndex((x) => x.id === doc.id);
  const out = arr.slice();
  if (i >= 0) { out[i] = doc; if ((i > 0 && out[i - 1].at > doc.at) || (i < out.length - 1 && out[i + 1].at < doc.at)) out.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)); return out; }
  let j = out.length;
  while (j > 0 && out[j - 1].at > doc.at) j--;
  out.splice(j, 0, doc);
  return out;
}

async function persist(entries: { c: Col; d: Base }[], markOutbox: boolean) {
  if (!idb) return;
  const tx = idb.transaction(['docs', 'meta'], 'readwrite');
  for (const e of entries) {
    tx.objectStore('docs').put({ c: e.c, d: e.d }, e.c + '/' + e.d.id);
    if (markOutbox) outbox[e.c + '/' + e.d.id] = e.d.v;
  }
  if (markOutbox) tx.objectStore('meta').put(outbox, 'outbox');
  await tx.done;
  outboxCount.value = Object.keys(outbox).length;
}

/** Yangi yozuv yoki mavjudini to‘liq almashtirish */
export async function put<C extends Col>(col: C, doc: Partial<DB[C][number]> & Record<string, any>): Promise<DB[C][number]> {
  const now = Date.now();
  const full = {
    ...doc,
    id: doc.id || uid(),
    at: doc.at ?? now,
    ct: (doc as any).ct ?? now,
    v: Math.max(now, (doc.v || 0) + 1),
    by: doc.by || actor.uid,
    byName: doc.byName || actor.name,
    dev: doc.dev || actor.dev
  } as unknown as DB[C][number];
  db.value = { ...db.value, [col]: insertSorted(db.value[col] as any, full as any) };
  await persist([{ c: col, d: full as any }], true);
  changeHook?.();
  return full;
}

/** Bir nechta yozuvni birdaniga (bitta tranzaksiyada) */
export async function putMany(items: { col: Col; doc: Record<string, any> }[]): Promise<Base[]> {
  const now = Date.now();
  const next = { ...db.value } as any;
  const entries: { c: Col; d: Base }[] = [];
  for (const it of items) {
    const full = { ...it.doc, id: it.doc.id || uid(), at: it.doc.at ?? now, ct: it.doc.ct ?? now, v: now, by: it.doc.by || actor.uid, byName: it.doc.byName || actor.name, dev: it.doc.dev || actor.dev } as Base;
    next[it.col] = insertSorted(next[it.col], full);
    entries.push({ c: it.col, d: full });
  }
  db.value = next;
  await persist(entries, true);
  changeHook?.();
  return entries.map((e) => e.d);
}

/** Mavjud yozuvni qisman o‘zgartirish (kim/qachon tarixda qoladi: oldingi muallif saqlanadi, editedBy qo‘shiladi) */
export async function update<C extends Col>(col: C, id: string, patch: Record<string, any>): Promise<void> {
  const cur = (db.value[col] as any[]).find((x) => x.id === id);
  if (!cur) throw new Error('Yozuv topilmadi');
  const now = Date.now();
  const full = { ...cur, ...patch, v: Math.max(now, cur.v + 1), editedBy: actor.uid, editedByName: actor.name, editedAt: now, dev: actor.dev };
  const entries: { c: Col; d: Base }[] = [{ c: col, d: full }];
  // Jurnal: oldingi va yangi qiymat (texnik to‘plamlardan tashqari)
  if (!QUIET.includes(col) || 'void' in patch || 'active' in patch || 'ok' in patch) {
    const prev: Record<string, any> = {}, next: Record<string, any> = {};
    for (const k of Object.keys(patch)) if (JSON.stringify(cur[k]) !== JSON.stringify(patch[k])) { prev[k] = cur[k] ?? null; next[k] = patch[k]; }
    if (Object.keys(next).length) {
      const log = { id: uid(), at: now, ct: now, v: now, by: actor.uid, byName: actor.name, dev: actor.dev, kind: patch.void ? 'bekor' : 'tahrir', col, docId: id, prev, next, text: patch.void ? `Bekor qilindi (${col}): ${patch.voidReason || ''}` : `O‘zgartirildi (${col}): ${Object.keys(next).join(', ')}` };
      entries.push({ c: 'log', d: log as any });
    }
  }
  const nextDb: any = { ...db.value, [col]: insertSorted(db.value[col] as any, full) };
  if (entries.length > 1) nextDb.log = insertSorted(nextDb.log, entries[1].d as any);
  db.value = nextDb;
  await persist(entries, true);
  changeHook?.();
}
const QUIET: Col[] = ['devices', 'audits', 'issues', 'log'];

/** Amalni bekor qilish: o‘chirilmaydi, hisobdan chiqadi */
export const voidDoc = (col: Col, id: string, reason: string) => update(col, id, { void: true, voidBy: actor.uid, voidAt: Date.now(), voidReason: reason });

/** Serverdan kelgan yozuvlarni qo‘llash. Lokal o‘zgarish hali yuborilmagan va yangiroq bo‘lsa, lokal qoladi. */
export async function applyRemote(col: Col, docs: Base[]): Promise<number> {
  if (!docs.length) return 0;
  let arr = db.value[col] as any[];
  const map = new Map(arr.map((x) => [x.id, x]));
  const entries: { c: Col; d: Base }[] = [];
  for (const d of docs) {
    if (dropFilter && dropFilter(col, d)) continue;   // sinov tozalanganidan oldingi yozuv — qabul qilinmaydi
    const local = map.get(d.id);
    const key = col + '/' + d.id;
    if (local && outbox[key] && local.v > d.v) continue;
    if (local && local.v === d.v && JSON.stringify(local) === JSON.stringify(d)) { if (outbox[key] && outbox[key] <= d.v) delete outbox[key]; continue; }
    arr = insertSorted(arr, d);
    map.set(d.id, d);
    entries.push({ c: col, d });
    if (outbox[key] && outbox[key] <= d.v) delete outbox[key];
  }
  if (entries.length) {
    db.value = { ...db.value, [col]: arr };
    await persist(entries, false);
    if (idb) await idb.put('meta', outbox, 'outbox');
    outboxCount.value = Object.keys(outbox).length;
  }
  return entries.length;
}

export function pendingKeys(): string[] { return Object.keys(outbox); }
export function getDoc(col: Col, id: string): Base | undefined { return (db.value[col] as Base[]).find((x) => x.id === id); }
export async function markSent(key: string, v: number) {
  if (outbox[key] && outbox[key] <= v) { delete outbox[key]; if (idb) await idb.put('meta', outbox, 'outbox'); outboxCount.value = Object.keys(outbox).length; }
}

/** Zaxira: butun bazani JSON qilish */
export function exportAll(): DB { return db.value; }
export async function importAll(data: Partial<DB>): Promise<number> {
  let n = 0;
  for (const c of COLS) {
    const arr = (data as any)[c];
    if (!Array.isArray(arr)) continue;
    const have = new Map((db.value[c] as any[]).map((x) => [x.id, x.v]));
    // Birlashtirish: bazadagi yozuv yangiroq bo‘lsa, zaxiradagisi uni bosib ketmaydi
    const entries = arr.filter((d: any) => d && typeof d.id === 'string' && typeof d.at === 'number' && !((have.get(d.id) ?? -1) >= (d.v || 0))).map((d: any) => ({ c, d }));
    let cur = db.value[c] as any[];
    for (const e of entries) cur = insertSorted(cur, e.d);
    db.value = { ...db.value, [c]: cur };
    await persist(entries, true);
    n += entries.length;
  }
  changeHook?.();
  return n;
}

/* ---------- Sinov ma’lumotlarini tozalash ---------- */
let dropFilter: ((col: Col, d: Base) => boolean) | null = null;
/** Serverdan kelgan qaysi yozuvlar tashlab yuborilishini belgilash (sinov tozalangan bo‘lsa) */
/** Namuna yozuvlari bo‘lishi mumkin bo‘lgan to‘plamlar (foydalanuvchi, qurilma va sozlamadan tashqari) */
export const DEMO_COLS: Col[] = COLS.filter((c) => c !== 'users' && c !== 'devices' && c !== 'settings');
export const setDropFilter = (fn: ((col: Col, d: Base) => boolean) | null) => { dropFilter = fn; };
/** Berilgan to‘plamlardan "before" vaqtidan oldin yaratilgan (ct) yozuvlarni qurilmadan o‘chirish. O‘chirilganlar soni */
export async function purge(cols: Col[], before: number, demo = false): Promise<{ col: Col; id: string }[]> {
  const next: any = { ...db.value };
  const gone: { col: Col; id: string }[] = [];
  // demo — namuna yozuvlari (demo: true) qaysi to‘plamda bo‘lmasin o‘chadi
  for (const c of demo ? DEMO_COLS : cols) {
    const all = cols.includes(c);
    const keep: Base[] = [];
    for (const d of next[c] as Base[]) { if ((all || d.demo) && (d.ct ?? d.at) < before) gone.push({ col: c, id: d.id }); else keep.push(d); }
    next[c] = keep;
  }
  if (!gone.length) return gone;
  db.value = next;
  for (const g of gone) delete outbox[g.col + '/' + g.id];
  if (idb) {
    const tx = idb.transaction(['docs', 'meta'], 'readwrite');
    for (const g of gone) tx.objectStore('docs').delete(g.col + '/' + g.id);
    tx.objectStore('meta').put(outbox, 'outbox');
    await tx.done;
  }
  outboxCount.value = Object.keys(outbox).length;
  return gone;
}

export async function wipeLocal(): Promise<void> {
  if (!idb) return;
  const tx = idb.transaction(['docs', 'meta'], 'readwrite');
  await tx.objectStore('docs').clear();
  await tx.objectStore('meta').delete('outbox');
  await tx.done;
  outbox = {};
  db.value = emptyDB();
  outboxCount.value = 0;
}
