import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { RangePick, Seg, Empty, toast } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db } from '../data/store';
import { settings } from '../ui/hooks';
import { productionReport, salesReport, financeReport, debtsReport, stockReport, payrollReport, type Table } from '../domain/reports';
import { rangeOf, fmtDateTime, toLocalInput, fromLocalInput, dayKey, toDateInput, fromDateInput, startOfDay, DAY, type Range } from '../lib/dates';
import { DailyCard } from '../ui/daily';
import { toCSV, toXLSX, download } from '../lib/export';
import { logEvent } from '../data/auth';

type Kind = 'daily' | 'prod' | 'sales' | 'fin' | 'debts' | 'stock' | 'pay';
const KINDS: [Kind, string][] = [['daily', 'Kunlik'], ['prod', 'Ishlab chiqarish'], ['sales', 'Savdo'], ['fin', 'Foyda va kassa'], ['debts', 'Qarzlar'], ['stock', 'Ombor'], ['pay', 'Ish haqi']];

export function build(kind: Kind, r: Range): Table[] {
  const d = db.value;
  switch (kind) {
    case 'daily': return [];
    case 'prod': return productionReport(d, r.from, r.to);
    case 'sales': return salesReport(d, r.from, r.to);
    case 'fin': return financeReport(d, r.from, r.to);
    case 'debts': return debtsReport(d, r.to);
    case 'stock': return stockReport(d, r.to);
    case 'pay': return payrollReport(d, r.from, r.to);
  }
}

export function TableView({ t }: { t: Table }) {
  return (
    <section class="stack" style="gap:8px;break-inside:avoid">
      <h2 style="font-size:17px">{t.title}</h2>
      {t.rows.length ? (
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr>{t.cols.map((c, i) => <th key={i} class={t.num?.[i] ? 'r' : ''}>{c}</th>)}</tr></thead>
          <tbody>{t.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} class={t.num?.[j] ? 'r' : ''}>{c}</td>)}</tr>)}</tbody>
          {t.foot && <tfoot><tr>{t.foot.map((c, j) => <td key={j} class={t.num?.[j] ? 'r' : ''}>{c}</td>)}</tr></tfoot>}
        </table></div>
      ) : <Empty title="Ma’lumot yo‘q" />}
      {t.note && <p class="small muted" style="margin:0">{t.note}</p>}
    </section>
  );
}

export function ReportsPage() {
  const [kind, setKind] = useState<Kind>('prod');
  const [range, setRange] = useState(rangeOf('today'));
  const [hours, setHours] = useState(false);
  const [day, setDay] = useState(startOfDay(Date.now()));
  const tables = build(kind, range);
  const label = KINDS.find((k) => k[0] === kind)![1];
  const meta = `${settings.value.brandName}. Davr: ${fmtDateTime(range.from)} — ${fmtDateTime(range.to)}. Tuzildi: ${fmtDateTime(Date.now())}`;
  const base = `${label.replace(/\s+/g, '-').toLowerCase()}_${dayKey(range.from)}_${dayKey(range.to)}`;
  const xlsx = async () => { try { await toXLSX(tables, base + '.xlsx', meta); await logEvent('hisobot', `Hisobot yuklab olindi: ${label} (Excel)`); } catch (e: any) { toast('Excel faylini yaratib bo‘lmadi: ' + (e?.message || ''), true); } };
  const csv = async () => { download(new Blob([toCSV(tables)], { type: 'text/csv;charset=utf-8' }), base + '.csv'); await logEvent('hisobot', `Hisobot yuklab olindi: ${label} (CSV)`); };
  return (
    <Shell title="Hisobotlar" sub={label}>
      {kind === 'daily' ? (
        <div class="stack">
          <Seg value={kind} onChange={setKind} options={KINDS} />
          <div class="row" style="gap:6px;align-items:center">
            <button class="icon-btn" aria-label="Oldingi kun" onClick={() => setDay(day - DAY)}><Icon name="chevL" /></button>
            <input class="inp" type="date" style="max-width:190px;height:44px" value={toDateInput(day)} max={toDateInput(Date.now())} onInput={(e) => { const v = (e.target as HTMLInputElement).value; if (v) setDay(fromDateInput(v)); }} />
            <button class="icon-btn" aria-label="Keyingi kun" disabled={day >= startOfDay(Date.now())} onClick={() => day < startOfDay(Date.now()) && setDay(day + DAY)}><Icon name="chevR" /></button>
          </div>
          <DailyCard day={day} />
          <p class="small muted" style="margin:0">Hisobot vaqti va eslatma: Sozlamalar → Umumiy → Kunlik hisobot.</p>
        </div>
      ) : (<>
      <div class="no-print stack">
        <Seg value={kind} onChange={setKind} options={KINDS} />
        <RangePick value={range} onChange={setRange} />
        <label class="check"><input type="checkbox" checked={hours} onChange={(e) => setHours((e.target as HTMLInputElement).checked)} />Soatigacha aniq davr</label>
        {hours && (
          <div class="row" style="gap:8px">
            <input class="inp" style="max-width:230px;height:44px" type="datetime-local" value={toLocalInput(range.from)} onInput={(e) => setRange({ key: 'custom', from: fromLocalInput((e.target as HTMLInputElement).value), to: range.to })} />
            <span class="muted">—</span>
            <input class="inp" style="max-width:230px;height:44px" type="datetime-local" value={toLocalInput(range.to)} onInput={(e) => setRange({ key: 'custom', from: range.from, to: fromLocalInput((e.target as HTMLInputElement).value) + 59_999 })} />
          </div>
        )}
        <div class="row">
          <button class="btn pri" onClick={xlsx}><Icon name="download" size={18} />Excel</button>
          <button class="btn" onClick={csv}><Icon name="download" size={18} />CSV</button>
          <button class="btn" onClick={() => window.print()}><Icon name="print" size={18} />PDF / chop etish</button>
        </div>
      </div>
      <div class="print-only"><h1 style="font-size:22px">{label}</h1><p>{meta}</p></div>
      <p class="small muted no-print" style="margin:0">{meta}</p>
      {tables.map((t) => <TableView key={t.title} t={t} />)}
      </>)}
    </Shell>
  );
}
