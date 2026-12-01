import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { db } from '../data/store';
import { Empty, SearchBox, Seg, useMore } from '../ui/kit';
import type { DB, Col } from '../data/types';
import { PAY_LABEL } from '../data/types';
import { byId } from '../domain/calc';
import { fmtAmt, fmtVol, fmtRate } from '../lib/num';
import { fmtDateTime, dayKey, fmtLong, fmtTime } from '../lib/dates';
import { raw, Raw } from '../lib/words';

export interface JRow { key: string; t: number; text: string; who: string; col: string; id: string; void?: boolean; kind: string }

const KIND: Record<string, string> = { loads: 'Yuk', batches: 'Arra', outputs: 'Tayyor', sales: 'Sotuv', returns: 'Qaytarish', receipts: 'Kirim', clientPays: 'To‘lov', supplierPays: 'Ta’minotchi', expenses: 'Harajat', salaryPays: 'Ish haqi', adjusts: 'Sanoq', transfers: 'Kassa', cashCounts: 'Kassa', products: 'Mahsulot', clients: 'Mijoz', suppliers: 'Ta’minotchi', employees: 'Hodim', machines: 'Stanok', rates: 'Kurs', log: 'Tizim' };

export function journal(d: DB): JRow[] {
  const cl = byId(d.clients), sp = byId(d.suppliers), pr = byId(d.products), ma = byId(d.machines), em = byId(d.employees);
  const devs = new Map(d.devices.map((x) => [x.devId + '|' + x.uid, x.name]));
  const rows: JRow[] = [];
  const who = (x: any) => [x.byName, devs.get(x.dev + '|' + x.by)].filter(Boolean).join(', ');
  const push = (col: Col, x: any, text: string) => rows.push({ key: col + x.id, t: x.ct || x.at, text, who: who(x), col, id: x.id, void: x.void, kind: KIND[col] || col });
  for (const x of d.loads) push('loads', x, `Yuk qabul qilindi: ${sp.get(x.supplierId)?.name || ''}, ${x.count} dona ${raw()}, ${fmtVol(x.vol)}, ${fmtAmt(x.cur, x.total)}`);
  for (const x of d.receipts) push('receipts', x, `Tovar kirimi: ${(x.supplierId && sp.get(x.supplierId)?.name) || 'ta’minotchisiz'}, ${x.items.length} xil, ${fmtAmt(x.cur, x.total)}`);
  for (const x of d.batches) push('batches', x, `Arraga berildi: ${ma.get(x.machineId)?.name || ''}, ${x.count} dona, ${fmtVol(x.vol)}`);
  for (const x of d.outputs) push('outputs', x, `Tayyor mahsulot: ${pr.get(x.productId)?.name || ''}, ${x.dona} dona`);
  for (const x of d.sales) push('sales', x, `Sotuv: ${x.clientId ? cl.get(x.clientId)?.name || '' : x.clientName || 'xaridor'}, ${fmtAmt(x.cur, x.total)}${x.debt ? `, ${fmtAmt(x.cur, x.debt)} nasiyaga` : ''}`);
  for (const x of d.returns) push('returns', x, `Qaytarish: ${x.clientId ? cl.get(x.clientId)?.name || '' : 'xaridor'}, ${fmtAmt(x.cur, x.total)}`);
  for (const x of d.clientPays) push('clientPays', x, `Mijoz to‘lovi: ${cl.get(x.clientId)?.name || ''}, ${fmtAmt(x.cur, x.amt)} (${PAY_LABEL[x.method]})`);
  for (const x of d.supplierPays) push('supplierPays', x, `Ta’minotchiga to‘lov: ${sp.get(x.supplierId)?.name || ''}, ${fmtAmt(x.cur, x.amt)}`);
  for (const x of d.expenses) push('expenses', x, `Harajat: ${x.cat}, ${fmtAmt(x.cur, x.amt)}${x.note ? ` (${x.note})` : ''}`);
  for (const x of d.salaryPays) push('salaryPays', x, `${{ avans: 'Avans', oylik: 'Ish haqi', bonus: 'Bonus', jarima: 'Jarima' }[x.kind]}: ${em.get(x.empId)?.name || ''}, ${fmtAmt('UZS', x.amt)}`);
  for (const x of d.adjusts) push('adjusts', x, `Ombor tuzatildi: ${x.productId ? pr.get(x.productId)?.name : raw()}, ${x.dona ?? ''} (${x.reason})`);
  for (const x of d.transfers) push('transfers', x, `Kassa amali: ${fmtAmt(x.cur, x.amt)} ${x.note || ''}`);
  for (const x of d.cashCounts) push('cashCounts', x, `Kassa sanog‘i: farq ${fmtAmt(x.cur, x.diff)}`);
  for (const x of d.rates) push('rates', x, `Kurs: 1 $ = ${fmtRate(x.rate100)} so‘m`);
  for (const x of d.products) push('products', x, `Mahsulot qo‘shildi: ${x.name}`);
  for (const x of d.clients) push('clients', x, `Yangi mijoz: ${x.name}`);
  for (const x of d.suppliers) push('suppliers', x, `Yangi ta’minotchi: ${x.name}`);
  for (const x of d.employees) push('employees', x, `Yangi hodim: ${x.name}`);
  for (const x of d.log) push('log', x, x.text);
  return rows.sort((a, b) => b.t - a.t);
}

export function JournalPage() {
  const [q, setQ] = useState('');
  const [k, setK] = useState('all');
  const all = journal(db.value);
  const ql = q.trim().toLowerCase();
  const kinds = ['all', 'Sotuv', 'Yuk', 'Arra', 'To‘lov', 'Harajat', 'Tizim'];
  const list = all.filter((r) => (k === 'all' || r.kind === k) && (!ql || r.text.toLowerCase().includes(ql) || r.who.toLowerCase().includes(ql)));
  const [shown, more] = useMore(list, 60);
  let lastDay = '';
  return (
    <Shell title="Amallar jurnali" sub="Kim, qachon, qaysi qurilmadan">
      <div class="row"><SearchBox value={q} onInput={setQ} placeholder="Matn yoki xodim" /></div>
      <Seg small value={k} onChange={setK} options={kinds.map((x) => [x, x === 'all' ? 'Hammasi' : x])} />
      {!list.length && <Empty title="Yozuv yo‘q" />}
      <div class="list">
        {shown.map((r) => {
          const dk = dayKey(r.t);
          const head = dk !== lastDay ? (lastDay = dk, <div class="muted small" style="padding:14px 0 4px;font-weight:600">{fmtLong(r.t)}</div>) : null;
          return (
            <div key={r.key}>
              {head}
              <div style="display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:10px;padding:9px 0;border-bottom:1px solid var(--line-2);align-items:start">
                <b class="small muted" title={fmtDateTime(r.t)}>{fmtTime(r.t)}</b>
                <div><div style={'font-size:15px;line-height:1.4' + (r.void ? ';text-decoration:line-through;color:var(--ink-3)' : '')}>{r.text}</div><div class="small muted">{r.who}</div></div>
                <span class="chip neutral">{r.kind}</span>
              </div>
            </div>
          );
        })}
      </div>
      {more}
    </Shell>
  );
}
