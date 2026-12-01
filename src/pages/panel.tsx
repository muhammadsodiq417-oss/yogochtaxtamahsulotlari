/* Admin panel: hamma narsa real vaqtda bir sahifada. Ma’lumot serverdan kelishi bilan o‘zi yangilanadi.
   Faqat ko‘rish uchun: savdo, pul, ishlab chiqarish, eng ko‘p sotilganlar, sotuvchilar, ogohlantirishlar, oxirgi amallar. */
import { useEffect, useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Empty, Seg } from '../ui/kit';
import { HourBars } from '../ui/wall';
import { db } from '../data/store';
import { sync } from '../data/sync';
import { maps, rate, settings } from '../ui/hooks';
import { live, loadStats, productStock, lowStock, overdue, batchStats } from '../domain/calc';
import { tills, cogs } from '../domain/finance';
import { salesAnalysis } from '../domain/analysis';
import { auditStatus } from '../ui/auditBanner';
import { journal } from './journal';
import { go } from '../ui/router';
import { convert, fmtAmt, fmtUZS, fmtVol, fmtScaled, mulDivRound, sum } from '../lib/num';
import { fmtQ } from '../lib/units';
import { startOfDay, startOfMonth, DAY, fmtTime, fmtRel, fmtLong } from '../lib/dates';
import { Raw } from '../lib/words';

const SYNC_TXT: Record<string, string> = { online: 'Serverga ulangan', connecting: 'Ulanmoqda…', offline: 'Internet yo‘q (qurilmada)', error: 'Server xatosi', off: 'Lokal rejim' };

export function PanelPage() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const [per, setPer] = useState<'day' | 'week' | 'month'>('day');
  const d = db.value;
  const rr = rate.value;
  const day = startOfDay(now), dEnd = day + DAY - 1;
  const from = per === 'day' ? day : per === 'week' ? day - 6 * DAY : startOfMonth(now);
  const inR = (t: number) => t >= from && t <= dEnd;
  const uzs = (a: number, c: 'UZS' | 'USD', r?: number) => convert(a, c, 'UZS', r || rr);

  // Savdo va pul
  const sales = live(d.sales).filter((s) => inR(s.at));
  const salesSum = sum(sales.map((s) => uzs(s.total, s.cur, s.rate100)));
  const debtGiven = sum(sales.map((s) => uzs(s.debt, s.cur, s.rate100)));
  const cashIn = sum(sales.flatMap((s) => s.pays.map((p) => uzs(p.amt, s.cur, s.rate100)))) + sum(live(d.clientPays).filter((p) => inR(p.at)).map((p) => uzs(p.amt, p.cur, p.rate100)));
  const exp = sum(live(d.expenses).filter((e) => inR(e.at)).map((e) => uzs(e.amt, e.cur, e.rate100)));
  const rcpt = sum(live(d.receipts).filter((r) => inR(r.at)).map((r) => uzs(r.total, r.cur, r.rate100)));
  const t = tills(d);
  const cg = cogs(d);
  const an = salesAnalysis(d, from, dEnd, cg, now);

  // Ishlab chiqarish
  const batches = live(d.batches);
  const doneVol = sum(batches.filter((b) => b.status === 'done' && b.doneAt && inR(b.doneAt)).map((b) => b.vol));
  const openVol = sum(batches.filter((b) => b.status === 'open').map((b) => b.vol));
  const outVol = sum(live(d.outputs).filter((o) => inR(o.at)).map((o) => o.vol));
  const rawRest = sum([...loadStats(d).values()].map((s) => s.restVol));
  const bs = batchStats(d);
  const doneIds = batches.filter((b) => b.status === 'done' && b.doneAt && inR(b.doneAt));
  const doneOut = sum(doneIds.map((b) => bs.get(b.id)?.outVol || 0));

  // Soatlik savdo (bugun)
  const hours = Array.from({ length: 24 }, () => 0);
  for (const s of live(d.sales)) if (s.at >= day && s.at <= dEnd) hours[new Date(s.at).getHours()] += uzs(s.total, s.cur, s.rate100);
  let h0 = 8, h1 = 20; hours.forEach((v, i) => { if (v) { h0 = Math.min(h0, i); h1 = Math.max(h1, i + 1); } });
  const nowH = new Date(now).getHours();
  const bars = hours.slice(h0, h1).map((v, k) => ({ label: String(h0 + k).padStart(2, '0'), v: h0 + k > nowH ? null : v }));

  // Ogohlantirishlar
  const stock = productStock(d);
  const lows = lowStock(d, stock);
  const lowM3 = settings.value.lowStockM3 || 0;
  const rawLow = lowM3 > 0 && rawRest < lowM3 * 1e9;
  const od = overdue(d, now);
  const au = auditStatus();
  const lastLog = d.log.length ? d.log[d.log.length - 1].at : 0;
  const feed = journal(d).slice(0, 10);
  const pm = maps.value.products;
  const top = an.rows.filter((r) => r.sum > 0).slice(0, 6);
  const maxTop = Math.max(1, ...top.map((r) => r.sum));
  const perTxt = per === 'day' ? 'bugun' : per === 'week' ? '7 kun' : 'shu oy';
  const pct = (x: number | null) => (x === null ? '' : ` (${x > 0 ? '+' : ''}${Math.round(x * 100)}%)`);
  const st = sync.value;

  return (
    <Shell title="Admin panel" sub={`${fmtLong(now)}, ${fmtTime(now)} · ${SYNC_TXT[st.status] || ''}${lastLog ? ` · oxirgi amal ${fmtRel(lastLog)}` : ''}`}>
      <div class="row between" style="gap:8px">
        <Seg value={per} onChange={setPer} options={[['day', 'Bugun'], ['week', '7 kun'], ['month', 'Shu oy']]} label="Davr" />
        <span class="small muted"><span class="live-dot" aria-hidden="true" /> Jonli: ma’lumot kiritilishi bilan yangilanadi</span>
      </div>

      <div class="figs">
        <div class="fig"><span class="l">Savdo, {perTxt}</span><span class="b">{fmtUZS(salesSum)}</span><span class="n">{sales.length} ta sotuv{an.avgCheck ? `, o‘rtacha ${fmtUZS(an.avgCheck)}` : ''}{per !== 'day' ? pct(an.change) : ''}</span></div>
        <div class="fig"><span class="l">Pul tushdi</span><span class="b">{fmtUZS(cashIn)}</span><span class="n">nasiyaga {fmtUZS(debtGiven)}</span></div>
        <div class="fig"><span class="l">Yalpi foyda</span><span class="b">{fmtUZS(an.profit)}</span><span class="n">harajat {fmtUZS(exp)}</span></div>
        <div class="fig"><span class="l">Kassada hozir</span><span class="b">{fmtUZS(t.cash.UZS)}</span><span class="n">{t.cash.USD ? fmtAmt('USD', t.cash.USD) + ' · ' : ''}bank {fmtUZS(t.bank.UZS)}</span></div>
      </div>
      <div class="figs">
        <div class="fig"><span class="l">Arradan o‘tdi</span><span class="b">{fmtVol(doneVol)}</span><span class="n">{doneVol ? `chiqim ${Math.round((doneOut / doneVol) * 100)}%` : perTxt}</span></div>
        <div class="fig"><span class="l">Arrada hozir</span><span class="b bluec">{fmtVol(openVol)}</span><span class="n">{batches.filter((b) => b.status === 'open').length} ta partiya</span></div>
        <div class="fig"><span class="l">Tayyor mahsulot</span><span class="b">{fmtVol(outVol)}</span><span class="n">{perTxt}</span></div>
        <div class="fig"><span class="l">{Raw()} qoldig‘i</span><span class={'b' + (rawLow ? ' debt' : '')}>{fmtVol(rawRest)}</span><span class="n">tovar kirimi {fmtUZS(rcpt)}</span></div>
      </div>

      {(lows.length > 0 || rawLow || od.length > 0 || au.open.length > 0) && (
        <section class="alert warn stack" style="gap:4px" role="alert">
          <b>Ogohlantirishlar</b>
          {rawLow && <span>{Raw()} kam qoldi: {fmtVol(rawRest)}</span>}
          {lows.length > 0 && <span>Kam qolgan mahsulot ({lows.length}): {lows.slice(0, 6).map((x) => `${x.product.name} — ${fmtQ(x.product, x.left)}`).join(', ')}{lows.length > 6 ? '…' : ''} <button class="btn sm ghost" onClick={() => go('stock')}>Ombor</button></span>}
          {od.length > 0 && <span>Muddati o‘tgan nasiya: {new Set(od.map((o) => o.clientId)).size} mijoz <button class="btn sm ghost" onClick={() => go('debts')}>Ko‘rish</button></span>}
          {au.open.length > 0 && <span>Audit: {au.open.length} ta nomuvofiqlik{au.crit ? `, ${au.crit} tasi jiddiy` : ''} <button class="btn sm ghost" onClick={() => go('audit')}>Ko‘rish</button></span>}
        </section>
      )}

      <div class="cols">
        <section class="panel stack" style="gap:8px">
          <div class="sec-h"><h2>Bugun soat bo‘yicha savdo</h2><span class="small muted">mln so‘m</span></div>
          <HourBars data={bars} nowIdx={nowH - h0} fmt={(v) => fmtScaled(mulDivRound(v, 1, 100_000), 1)} />
        </section>
        <section class="stack" style="gap:6px">
          <div class="sec-h"><h2>Eng ko‘p sotilgan, {perTxt}</h2><button class="btn sm" onClick={() => go('reports')}>Tahlil</button></div>
          {top.length ? top.map((r) => (
            <div key={r.productId} style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;padding:5px 0;border-bottom:1px solid var(--line-2)">
              <span style="font-weight:500">{r.name}</span><b class="num">{fmtUZS(r.sum)}</b>
              <div class="bar" style="grid-column:1/-1"><span style={`width:${Math.round((r.sum / maxTop) * 100)}%`} /></div>
              <span class="small muted" style="grid-column:1/-1">{fmtQ(pm.get(r.productId), r.qty)}{r.daysLeft !== null ? ` · qoldiq ${r.daysLeft} kunga yetadi` : ''}</span>
            </div>
          )) : <Empty title={`${perTxt[0].toUpperCase() + perTxt.slice(1)} sotuv yo‘q`} />}
        </section>
      </div>

      <div class="cols">
        <section class="stack" style="gap:6px">
          <div class="sec-h"><h2>Sotuvchilar, {perTxt}</h2></div>
          {an.sellers.length ? an.sellers.map((x) => <div key={x.key} class="kv"><span>{x.key}: {x.n} ta sotuv{x.debt ? `, nasiya ${fmtUZS(x.debt)}` : ''}</span><b>{fmtUZS(x.sum)}</b></div>) : <Empty title="Sotuv yo‘q" />}
          <div class="sec-h" style="margin-top:8px"><h2>Kategoriyalar</h2></div>
          {an.cats.length ? an.cats.map((c) => <div key={c.key} class="kv"><span>{c.key}</span><b>{Math.round(c.share * 100)}% · {fmtUZS(c.sum)}</b></div>) : <Empty title="Ma’lumot yo‘q" />}
        </section>
        <section class="stack" style="gap:6px">
          <div class="sec-h"><h2>Oxirgi amallar</h2><button class="btn sm" onClick={() => go('journal')}>Hammasi</button></div>
          {feed.length ? <div class="list">{feed.map((j) => (
            <div key={j.key} style="display:grid;grid-template-columns:52px minmax(0,1fr);gap:10px;padding:7px 0;border-bottom:1px solid var(--line-2)">
              <b class="small muted">{fmtTime(j.t)}</b><div><div style="font-size:14px;line-height:1.4">{j.text}</div><div class="small muted">{j.who} · {fmtRel(j.t)}</div></div>
            </div>
          ))}</div> : <Empty title="Hali amal yo‘q" />}
        </section>
      </div>
      <p class="small muted" style="margin:0">Kurs: 1 $ = {fmtScaled(rr, 2, 2, true)} so‘m. Summalar so‘mga sotuv kursi bo‘yicha o‘tkazilgan.</p>
    </Shell>
  );
}
