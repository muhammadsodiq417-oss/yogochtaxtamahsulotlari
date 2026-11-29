/* Hisobotlarni faylga saqlash: Excel (.xlsx), CSV, JSON zaxira */
import type { Table } from '../domain/reports';

export function download(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const clean0 = (v: any) => String(v ?? '').replace(/[\u00a0\u202f]/g, ' ');
/** Formula in'ektsiyasidan himoya: matn =, +, -, @ bilan boshlansa Excel uni formula deb bajarmasligi uchun */
const clean = (v: any) => { const s = clean0(v); return /^[=+\-@\t\r]/.test(s) && toNumber(s) === null ? "'" + s : s; };
/** "12 790,50 so‘m" → 12790.5 ; raqam bo‘lmasa null */
export function toNumber(v: any): number | null {
  if (typeof v === 'number') return v;
  const s = clean0(v).replace(/so‘m|m³|dona|kun|\$|%|\s/g, '').replace('−', '-').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

export function toCSV(tables: Table[]): string {
  const esc = (v: any) => { const s = clean(v); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const out: string[] = [];
  for (const t of tables) {
    out.push(esc(t.title));
    out.push(t.cols.map(esc).join(';'));
    for (const r of t.rows) out.push(r.map(esc).join(';'));
    if (t.foot) out.push(t.foot.map(esc).join(';'));
    out.push('');
  }
  return '﻿' + out.join('\r\n');
}

export async function toXLSX(tables: Table[], fileName: string, meta: string) {
  const XLSX: any = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  for (const t of tables) {
    const aoa: any[][] = [[t.title], [meta], [], t.cols];
    for (const r of t.rows) aoa.push(r.map((c, i) => (t.num?.[i] ? toNumber(c) ?? clean(c) : clean(c))));
    if (t.foot) aoa.push(t.foot.map((c, i) => (t.num?.[i] ? toNumber(c) ?? clean(c) : clean(c))));
    if (t.note) aoa.push([], [t.note]);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = t.cols.map((c, i) => ({ wch: Math.min(48, Math.max(10, c.length + 2, ...t.rows.slice(0, 200).map((r) => clean(r[i]).length + 1))) }));
    let name = t.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || 'Jadval';
    let k = 2;
    while (used.has(name)) name = name.slice(0, 26) + ' ' + k++;
    used.add(name);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
}
