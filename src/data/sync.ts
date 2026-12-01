/* Server bilan sinxronlash: lokal o‘zgarishlar serverga, boshqa qurilmalardagi o‘zgarishlar bu yerga */
import { signal } from '@preact/signals';
import { applyRemote, db, markSent, metaGet, metaSet, onLocalChange, pendingKeys } from './store';
import { READ } from './perm';
import type { Col, Role } from './types';

export type SyncStatus = 'off' | 'connecting' | 'online' | 'offline' | 'error';
export const sync = signal<{ status: SyncStatus; err: string; last: number }>({ status: 'off', err: '', last: 0 });

let fbm: typeof import('./fb') | null = null;
let unsubs: (() => void)[] = [];
let timer: any = null;
let pushing = false;
let failed: Record<string, string> = {};
let started = false;

export const setFbModule = (m: typeof import('./fb')) => { fbm = m; };
export const getFb = () => fbm;

const ORDER: Col[] = ['users', 'devices', 'settings', 'rates'];

export function startSync(role: Role, onOwnUserChange?: () => void) {
  if (!fbm) return;
  stopSync();
  started = true;
  sync.value = { ...sync.value, status: navigator.onLine ? 'connecting' : 'offline', err: '' };
  const cols = (Object.keys(READ) as Col[]).filter((c) => READ[c].includes(role));
  for (const col of cols) {
    (async () => {
      const cur = ((await metaGet<number>('cur:' + col)) || 0);
      const since = Math.max(0, cur - 60_000); // xavfsizlik uchun 1 daqiqa oldindan
      const un = fbm!.listen(col, since, async (docs, max) => {
        if (docs.length) {
          await applyRemote(col, docs);
          if (col === 'users' && onOwnUserChange) onOwnUserChange();
        }
        if (max > cur) await metaSet('cur:' + col, max);
        sync.value = { status: 'online', err: '', last: Date.now() };
      }, (e) => {
        const code = fbm!.errCode(e);
        sync.value = { ...sync.value, status: code.includes('permission') ? 'error' : 'offline', err: code };
      });
      unsubs.push(un);
    })();
  }
  onLocalChange(() => schedule(200));
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  schedule(100);
}

function onOnline() { sync.value = { ...sync.value, status: 'connecting' }; failed = {}; schedule(300); }
function onOffline() { sync.value = { ...sync.value, status: 'offline' }; }

export function stopSync() {
  for (const u of unsubs) { try { u(); } catch { /* */ } }
  unsubs = [];
  started = false;
  window.removeEventListener('online', onOnline);
  window.removeEventListener('offline', onOffline);
  if (timer) clearTimeout(timer);
}

export function schedule(ms: number) {
  if (!fbm || !started) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(pushAll, ms);
}

function rank(key: string) { const c = key.split('/')[0] as Col; const i = ORDER.indexOf(c); return i < 0 ? ORDER.length : i; }

async function pushAll() {
  if (!fbm || pushing) return;
  if (!navigator.onLine) { sync.value = { ...sync.value, status: 'offline' }; return; }
  pushing = true;
  try {
    const keys = pendingKeys().filter((k) => !failed[k]).sort((a, b) => rank(a) - rank(b));
    // Guruhlar ketma-ket: avval foydalanuvchi, keyin qurilma, sozlama, kurs — server qoidalari shularga tayanadi
    const parts: string[][] = [];
    let prevRank = -1;
    for (const k of keys) { const r = rank(k); if (r !== prevRank || parts[parts.length - 1].length >= 8 || r < ORDER.length) { parts.push([]); prevRank = r; } parts[parts.length - 1].push(k); }
    for (const part of parts) {
      await Promise.all(part.map(async (key) => {
        const [col, id] = key.split('/') as [Col, string];
        const d = (db.value[col] as any[]).find((x) => x.id === id);
        if (!d) { await markSent(key, Number.MAX_SAFE_INTEGER); return; }
        try {
          await withTimeout(fbm!.pushDoc(col, d), 20000);
          await markSent(key, d.v);
        } catch (e) {
          const code = fbm!.errCode(e);
          if (code.includes('permission')) failed[key] = code;
          throw e;
        }
      })).catch((e) => { sync.value = { ...sync.value, status: navigator.onLine ? 'error' : 'offline', err: fbm!.errCode(e) }; });
    }
    if (!pendingKeys().filter((k) => !failed[k]).length) {
      const nf = Object.keys(failed).length;
      // Server rad etgan yozuv bor ekan — holat "xato" (qizil), jimgina "yashil" ko‘rsatilmaydi
      sync.value = nf ? { status: 'error', err: `${nf} ta yozuvni server qabul qilmadi (ruxsat yo‘q)`, last: sync.value.last } : { status: 'online', err: '', last: Date.now() };
    }
  } finally {
    pushing = false;
    if (pendingKeys().filter((k) => !failed[k]).length && navigator.onLine) schedule(15000);
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}
export const failedCount = () => Object.keys(failed).length;
