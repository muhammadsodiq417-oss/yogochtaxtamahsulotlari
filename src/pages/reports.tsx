import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { RangePick, Seg, Empty, toast } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db } from '../data/store';
import { settings } from '../ui/hooks';
import { productionReport, salesReport, financeReport, debtsReport, stockReport, payrollReport, analysisReport, type Table } from '../domain/reports';
import { salesAnalysis } from '../domain/analysis';
import { maps } from '../ui/hooks';
import { fmtUZS } from '../lib/num';
import { fmtQ } from '../lib/units';
import { rangeOf, fmtDateTime, toLocalInput, fromLocalInput, dayKey, toDateInput, fromDateInput, startOfDay, DAY, type Range } from '../lib/dates';
import { DailyCard } from '../ui/daily';
import { toCSV, toXLSX, download } from '../lib/export';
import { logEvent } from '../data/auth';

type Kind = 'daily' | 'analysis' | 'prod' | 'sales' | 'fin' | 'debts' | 'stock' | 'pay';
const KINDS: [Kind, string][] = [['daily', 'Kunlik'], ['prod', 'Ishlab chiqarish'], ['sales', 'Savdo'], ['analysis', 'Savdo tahlili'], ['fin', 'Foyda va kassa'], ['debts', 'Qarzlar'], ['stock', 'Ombor'], ['pay', 'Ish haqi']];

export function build(kind: Kind, r: Range): Table[] {
  const d = db.value;
  switch (kind) {
    case 'daily': return [];
    case 'analysis': return analysisReport(d, r.from, r.to);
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

/** Savdo tahlili: asosiy raqamlar va eng ko‘p sotilganlar (ustunlar bilan) */
const STATUS_CLS: Record<string, string> = { 'O‘smoqda ↑': 'ok', 'Kamaymoqda ↓': 'debt', 'Sotilmayapti': 'debt', 'Tez tugaydi': 'saw', 'Yangi': 'ready', 'Barqaror': 'neutral' };
function AnalysisTop({ from, to }: { from: number; to: number }) {
  const a = salesAnalysis(db.value, from, to);
  const pm = maps.value.products;
  const top = a.rows.filter((r) => r.sum > 0).slice(0, 8);
  const max = Math.max(1, ...top.map((r) => r.sum));
  const pct = (x: number | null) => (x === null ? '—' : `${x > 0 ? '+' : ''}${Math.round(x * 1000) / 10}%`);
  return (
    <section class="stack" style="gap:12px">
      <div class="figs">
        <div class="fig"><span class="l">Tushum</span><span class="b">{fmtUZS(a.total)}</span><span class={'n ' + (a.change !== null && a.change < 0 ? 'debt' : '')}>oldingi davrga {pct(a.change)}</span></div>
        <div class="fig"><span class="l">Sotuvlar</span><span class="b">{a.count}</span><span class="n">o‘rtacha chek {fmtUZS(a.avgCheck)}</span></div>
        <div class="fig"><span class="l">Yalpi foyda</span><span class="b">{fmtUZS(a.profit)}</span><span class="n">marja {a.total > 0 ? Math.round((a.profit / a.total) * 1000) / 10 : 0}%</span></div>
        <div class="fig"><span class="l">Sotilmayotgan</span><span class={'b' + (a.idle.length ? ' debt' : '')}>{a.idle.length} xil</span><span class="n">omborda bor, sotuv yo‘q</span></div>
      </div>
      <div class="cols">
        <section class="stack" style="gap:6px">
          <h2 style="font-size:17px">Eng ko‘p sotilgan</h2>
          {top.length ? top.map((r) => (
            <div key={r.productId} style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;padding:6px 0;border-bottom:1px solid var(--line-2)">
              <span style="font-weight:500">{r.name} <span class={'chip ' + (STATUS_CLS[r.status] || 'neutral')} style="height:20px;font-size:11px;margin-left:4px">{r.status}</span></span><b class="num">{fmtUZS(r.sum)}</b>
              <div class="bar" style="grid-column:1/-1"><span style={`width:${Math.round((r.sum / max) * 100)}%`} /></div>
              <span class="small muted" style="grid-column:1/-1">{fmtQ(pm.get(r.productId), r.qty)} · ulushi {Math.round(r.share * 1000) / 10}% · {pct(r.change)} · ABC: {r.abc}{r.daysLeft !== null ? ` · qoldiq ${r.daysLeft} kunga yetadi` : ''}</span>
            </div>
          )) : <Empty title="Bu davrda sotuv yo‘q" />}
        </section>
        <section class="stack" style="gap:6px">
          <h2 style="font-size:17px">Kategoriyalar</h2>
          {a.cats.length ? a.cats.map((c) => (
            <div key={c.key} style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;padding:6px 0;border-bottom:1px solid var(--line-2)">
              <span>{c.key}</span><b class="num">{Math.round(c.share * 1000) / 10}%</b>
              <div class="bar" style="grid-column:1/-1"><span style={`width:${Math.round(c.share * 100)}%`} /></div>
              <span class="small muted" style="grid-column:1/-1">{fmtUZS(c.sum)} · oldingi davrga {pct(c.change)}</span>
            </div>
          )) : <Empty title="Ma’lumot yo‘q" />}
          {a.sellers.length > 0 && <>
            <h2 style="font-size:17px;margin-top:8px">Sotuvchilar</h2>
            {a.sellers.map((x) => <div key={x.key} class="kv"><span>{x.key}: {x.n} ta sotuv</span><b>{fmtUZS(x.sum)}</b></div>)}
          </>}
        </section>
      </div>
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
      {kind === 'analysis' && <AnalysisTop from={range.from} to={range.to} />}
      {tables.map((t) => <TableView key={t.title} t={t} />)}
      </>)}
    </Shell>
  );
}
