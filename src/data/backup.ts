/* Zaxira nusxa: har kuni avtomatik (qurilmada 7 kunlik), faylga yuklab olish, tekshirish va tiklash */
import { signal } from '@preact/signals';
import { db, metaGet, metaSet, metaDel, importAll, exportAll } from './store';
import { COLS, type DB } from './types';
import { closingAt } from '../domain/audit';
import { dayKey } from '../lib/dates';
import { download } from '../lib/export';

export interface BackupInfo { at: number; day: string; hash: string; size: number; count: number }
export const lastBackup = signal<BackupInfo | null>(null);

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
const countDocs = (d: Partial<DB>) => COLS.reduce((a, c) => a + ((d as any)[c]?.length || 0), 0);

export async function makeBackup(): Promise<{ text: string; info: BackupInfo }> {
  const data = exportAll();
  const at = Date.now();
  const dataJson = JSON.stringify(data);
  const hash = await sha256(dataJson);
  const closing = closingAt(data, at);
  const text = JSON.stringify({ app: 'yogoch-hisob', v: 1, at, hash, closing, data });
  return { text, info: { at, day: dayKey(at), hash, size: text.length, count: countDocs(data) } };
}

export async function loadBackupInfo() { lastBackup.value = (await metaGet<BackupInfo>('bk:last')) || null; }

/** Kuniga bir marta qurilma xotirasiga nusxa */
export async function autoBackup(): Promise<void> {
  const last = await metaGet<BackupInfo>('bk:last');
  const today = dayKey(Date.now());
  if (last && last.day === today) { lastBackup.value = last; return; }
  if (!countDocs(db.value)) return;
  const { text, info } = await makeBackup();
  await metaSet('bk:' + info.day, text);
  const list: string[] = ((await metaGet<string[]>('bk:list')) || []).filter((d) => d !== info.day);
  list.push(info.day);
  while (list.length > 7) await metaDel('bk:' + list.shift());
  await metaSet('bk:list', list);
  await metaSet('bk:last', info);
  lastBackup.value = info;
}
export async function listLocalBackups(): Promise<string[]> { return ((await metaGet<string[]>('bk:list')) || []).slice().reverse(); }
export async function getLocalBackup(day: string): Promise<string | undefined> { return metaGet<string>('bk:' + day); }

export async function downloadBackup(): Promise<BackupInfo> {
  const { text, info } = await makeBackup();
  download(new Blob([text], { type: 'application/json' }), `zaxira_${info.day}_${new Date(info.at).toTimeString().slice(0, 5).replace(':', '-')}.json`);
  await metaSet('bk:last', info);
  lastBackup.value = info;
  return info;
}

export interface VerifyResult { ok: boolean; problems: string[]; count: number; at: number; data?: DB }
/** Tiklash sinovi: butunlik (SHA-256), tuzilma, ID takrorlanmasligi va yopilish qoldiqlarini qayta hisoblash */
export async function verifyBackup(text: string): Promise<VerifyResult> {
  const problems: string[] = [];
  let obj: any;
  try { obj = JSON.parse(text); } catch { return { ok: false, problems: ['Fayl JSON emas yoki buzilgan'], count: 0, at: 0 }; }
  if (obj?.app !== 'yogoch-hisob' || !obj.data) return { ok: false, problems: ['Bu ilovaning zaxira fayli emas'], count: 0, at: 0 };
  const data = obj.data as DB;
  const h = await sha256(JSON.stringify(data));
  if (h !== obj.hash) problems.push('Nazorat summasi (SHA-256) mos emas: fayl o‘zgartirilgan yoki buzilgan');
  for (const c of COLS) {
    const arr = (data as any)[c];
    if (arr === undefined) { (data as any)[c] = []; continue; }
    if (!Array.isArray(arr)) { problems.push(`${c}: ro‘yxat emas`); continue; }
    const ids = new Set<string>();
    for (const d of arr) {
      if (!d || typeof d.id !== 'string' || typeof d.at !== 'number') { problems.push(`${c}: noto‘g‘ri yozuv`); break; }
      if (ids.has(d.id)) { problems.push(`${c}: takroriy ID ${d.id}`); break; }
      ids.add(d.id);
    }
  }
  if (obj.closing) {
    const re = closingAt(data, obj.at);
    for (const k of Object.keys(obj.closing)) if ((re as any)[k] !== obj.closing[k]) problems.push(`Qayta hisoblashda farq: ${k}`);
  }
  return { ok: !problems.length, problems, count: countDocs(data), at: obj.at, data };
}

export async function restoreBackup(text: string): Promise<{ ok: boolean; n: number; problems: string[] }> {
  const v = await verifyBackup(text);
  if (!v.ok || !v.data) return { ok: false, n: 0, problems: v.problems };
  const n = await importAll(v.data);
  return { ok: true, n, problems: [] };
}
