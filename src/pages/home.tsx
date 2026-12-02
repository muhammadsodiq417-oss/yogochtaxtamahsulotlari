import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Wall, HourBars } from '../ui/wall';
import { Count, Seg, Empty, Fold } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db } from '../data/store';
import { role, session } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { rate, maps, fmtBal } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { loadStats, hourly, live, productStock, clientBalances, supplierBalances, balToUZS, overdue, batchStats, orderStats, visibleOrders, rawLabel, payroll, lowStock } from '../domain/calc';
import { fmtVol, fmtUZS, fmtInt, fmtLen, fmtScaled, mulDivRound, convert, sum, pct } from '../lib/num';
import { startOfDay, startOfMonth, DAY, fmtLong, fmtTime, fmtRel, dayKey } from '../lib/dates';
import { DailyCard } from '../ui/daily';
import { go } from '../ui/router';
import { journal } from './journal';
import { auditStatus, STATUS } from '../ui/auditBanner';
import { lastBackup } from '../data/backup';
import { tills, profit, inventoryValue } from '../domain/finance';
import { fmtDateTime } from '../lib/dates';
import { fmtAmt } from '../lib/num';
import { raw, Raw } from '../lib/words';
import { fmtQ } from '../lib/units';
import { LotWarnings } from '../ui/lotWarn';
import { payUnitsText } from './saw';

const volFmt = (v: number) => fmtVol(v);

export function Home() {
  const r = role.value;
  const d = db.value;
  const [day, setDay] = useState(startOfDay(Date.now()));
  const [series, setSeries] = useState<'out' | 'log'>('out');
  const [unit, setUnit] = useState<'m3' | 'dona' | 'metr'>('m3');
  const isToday = day === startOfDay(Date.now());
  const dEnd = day + DAY - 1;

  const ls = loadStats(d);
  const activeLoads = [...ls.values()].filter((s) => s.restVol > 0 || s.openVol > 0 || live(d.batches).some((b) => b.loadId === s.load.id && ((b.at >= day && b.at <= dEnd) || (b.doneAt || 0) >= day)));
  const inVol = sum(activeLoads.map((s) => s.inVol));
  const doneAll = sum(activeLoads.map((s) => s.doneVol));
  const openVol = sum([...ls.values()].map((s) => s.openVol));
  const restVol = sum([...ls.values()].map((s) => s.restVol));
  const batches = live(d.batches);
  const doneToday = sum(batches.filter((b) => b.status === 'done' && (b.doneAt || 0) >= day && (b.doneAt || 0) <= dEnd).map((b) => b.vol));
  const outsToday = live(d.outputs).filter((o) => o.at >= day && o.at <= dEnd);
  const outVolToday = sum(outsToday.map((o) => o.vol));
  const logsToday = sum(batches.filter((b) => b.at >= day && b.at <= dEnd).map((b) => b.vol));
  const lastLoad = activeLoads.sort((a, b) => b.load.at - a.load.at)[0]?.load;

  // soatlik: 07:00 dan 20:00 gacha (faoliyat bo‘lsa kengayadi)
  const hrs = hourly(d, day, dEnd);
  let h0 = 7, h1 = 20;
  hrs.forEach((h, i) => { if (h.outVol || h.logVol) { h0 = Math.min(h0, i); h1 = Math.max(h1, i + 1); } });
  const nowH = isToday ? new Date().getHours() : 99;
  const bars = hrs.slice(h0, h1).map((h, k) => { const i = h0 + k; return { label: String(i).padStart(2, '0'), v: i > nowH ? null : series === 'out' ? h.outVol : h.logVol }; });

  // tayyor mahsulot bugun mahsulot bo‘yicha
  const prodMap = new Map<string, { dona: number; vol: number; len: number }>();
  for (const o of outsToday) { const p = maps.value.products.get(o.productId); const x = prodMap.get(o.productId) || { dona: 0, vol: 0, len: 0 }; x.dona += o.dona; x.vol += o.vol; x.len += o.dona * (p?.l || 0); prodMap.set(o.productId, x); }
  const prodRows = [...prodMap.entries()].map(([id, x]) => ({ name: maps.value.products.get(id)?.name || '—', ...x })).sort((a, b) => b.vol - a.vol);
  const key = unit === 'm3' ? 'vol' : unit === 'dona' ? 'dona' : 'len';
  const maxP = Math.max(1, ...prodRows.map((p) => (p as any)[key]));
  const showU = (x: { dona: number; vol: number; len: number }) => unit === 'm3' ? fmtVol(x.vol) : unit === 'dona' ? fmtInt(x.dona) + ' dona' : fmtLen(x.len);

  const title = doneToday ? `${isToday ? 'Bugun' : fmtLong(day) + ':'} ${fmtVol(doneToday)} arradan o‘tdi` : outVolToday ? `${isToday ? 'Bugun' : fmtLong(day) + ':'} ${fmtVol(outVolToday)} tayyor mahsulot` : restVol ? `Omborda ${fmtVol(restVol)} ${raw()}` : 'Yuk devori bo‘sh';
  const bstat = batchStats(d);
  const doneBatches = batches.filter((b) => b.status === 'done' && (b.doneAt || 0) >= day && (b.doneAt || 0) <= dEnd);
  const doneOut = sum(doneBatches.map((b) => bstat.get(b.id)?.outVol || 0));
  const yieldTxt = doneToday && doneOut ? `, chiqim ${pct(doneOut, doneToday)}%` : '';

  const boss = isBoss(r);
  const stock = productStock(d);
  const stockVol = sum([...stock.values()].filter((s) => s.dona > 0).map((s) => s.vol));
  const salesToday = live(d.sales).filter((s) => s.at >= day && s.at <= dEnd);
  const rr = rate.value;
  const salesUZS = sum(salesToday.map((s) => convert(s.total, s.cur, 'UZS', s.rate100 || rr)));
  const cb = clientBalances(d);
  const debtTotal = sum([...cb.values()].map((b) => Math.max(0, balToUZS(b, rr))));
  const debtors = [...cb.entries()].filter(([, b]) => b.UZS > 0 || b.USD > 0).map(([id, b]) => ({ id, b, uzs: balToUZS(b, rr) })).sort((a, b) => b.uzs - a.uzs);
  const od = overdue(d);
  const odIds = new Set(od.map((o) => o.clientId));
  const sb = supplierBalances(d);
  const supDebt = sum([...sb.values()].map((b) => Math.max(0, balToUZS(b, rr))));
  const expToday = sum(live(d.expenses).filter((e) => e.at >= day && e.at <= dEnd).map((e) => convert(e.amt, e.cur, 'UZS', e.rate100 || rr)));
  const openBatches = batches.filter((b) => b.status === 'open');

  return (
    <Shell title="Bosh panel" sub={fmtLong(day) + (isToday ? ', ' + fmtTime(Date.now()) : '')} flush>
      {r === 'arrachi' && <><SawyerActions /><OrdersStrip /><MyWork day={day} dEnd={dEnd} /></>}
      {r === 'sotuvchi' && <MySales day={day} dEnd={dEnd} />}
      <section class="hero">
        <div class="row between" style="gap:8px">
          <div class="row" style="gap:4px">
            <button class="icon-btn" aria-label="Oldingi kun" onClick={() => setDay(day - DAY)}><Icon name="chevL" /></button>
            <b style="min-width:110px;text-align:center">{isToday ? 'Bugun' : fmtLong(day)}</b>
            <button class="icon-btn" aria-label="Keyingi kun" disabled={isToday} style={isToday ? 'opacity:.3' : ''} onClick={() => !isToday && setDay(day + DAY)}><Icon name="chevR" /></button>
          </div>
          {lastLoad && <span class="meta small desk">Oxirgi yuk: {maps.value.suppliers.get(lastLoad.supplierId)?.name}, {lastLoad.truck || ''} {fmtRel(lastLoad.at)}, {fmtVol(lastLoad.vol)}</span>}
        </div>
        <h1 class="h1">{title}{yieldTxt}</h1>
        <div class="hero-grid">
          <Wall inVol={inVol} doneVol={doneAll} openVol={openVol} />
          <div class="hero-side">
            <div class="figrow">
              <div><div class="l"><span class="key" style="border:1.5px dashed currentColor" />Arradan o‘tdi</div><div class="b"><Count value={doneToday} format={volFmt} /></div></div>
              <div><div class="l" style="color:var(--blue-ink);font-weight:600"><span class="key" style="background:var(--blue)" />Arrada hozir</div><div class="b" style="color:var(--blue-ink)"><Count value={openVol} format={volFmt} /></div></div>
              <div><div class="l"><span class="key" style="background:var(--heart)" />Omborda</div><div class="b"><Count value={restVol} format={volFmt} /></div></div>
            </div>
            {inVol > 0 && <div class="flowbar" aria-hidden="true"><span style={`width:${(doneAll / inVol) * 100}%;background:var(--pine-ink)`} /><span style={`width:${(openVol / inVol) * 100}%;background:var(--blue)`} /></div>}
            <Fold id="home-hours" bare title="Soatlik oqim" summary="tayyor mahsulot va arraga berilgan, soat bo‘yicha">
              <Seg small value={series} onChange={setSeries} options={[['out', 'Tayyor mahsulot'], ['log', 'Arraga berildi']]} />
              <HourBars data={bars} nowIdx={isToday ? nowH - h0 : -1} color="var(--pine-ink)" fmt={(v) => fmtScaled(mulDivRound(v, 1, 1e8), 1)} height={104} />
              <span class="small" style="opacity:.8">m³, soat bo‘yicha. Ko‘k ustun: hozirgi soat.</span>
            </Fold>
          </div>
        </div>
      </section>

      {r !== 'arrachi' && <OrdersStrip />}

      {boss && <Fold id="home-daily" title={isToday ? 'Kunlik hisobot: bugun' : `Kunlik hisobot: ${fmtLong(day)}`} summary="yuk, arra, savdo, ish haqi · eshitish va nusxa olish"><DailyCard day={day} compact /></Fold>}

      {(can(r, 'batches') || can(r, 'outputs')) && r !== 'arrachi' && (
        <div class="row no-print" style="gap:8px">
          {can(r, 'batches') && <button class="btn" onClick={() => openDialog('batch')}><Icon name="saw" size={18} />Arraga berish</button>}
          {can(r, 'outputs') && <button class="btn" onClick={() => openDialog('output')}><Icon name="out" size={18} />Tayyor mahsulot</button>}
          {can(r, 'loads') && <button class="btn" onClick={() => go('loads/new')}><Icon name="truck" size={18} />Yuk qabul</button>}
          {can(r, 'sales') && <button class="btn pri" onClick={() => go('sales/new')}><Icon name="sale" size={18} />Sotuv</button>}
        </div>
      )}

      {r !== 'arrachi' && (
        <div class="figs">
          <div class="fig"><span class="l">Tayyor mahsulot qoldig‘i</span><span class="b"><Count value={stockVol} format={volFmt} /></span><span class="n">{[...stock.values()].filter((s) => s.dona > 0).length} xil mahsulot</span></div>
          {can(r, 'sales', 'read') && <div class="fig"><span class="l">{isToday ? 'Bugungi' : 'Kunlik'} savdo</span><span class="b"><Count value={salesUZS} format={fmtUZS} /></span><span class="n">{salesToday.length} ta sotuv{rr ? `, $${fmtInt(Math.round(convert(salesUZS, 'UZS', 'USD', rr) / 100))}` : ''}</span></div>}
          {can(r, 'clients', 'read') && <div class="fig"><span class="l">Nasiya jami</span><span class="b debt"><Count value={debtTotal} format={fmtUZS} /></span><span class="n">{debtors.length} mijoz{odIds.size ? `, ${odIds.size} tasi muddati o‘tgan` : ''}</span></div>}
          {boss && <div class="fig"><span class="l">Ta’minotchiga qarzimiz</span><span class="b"><Count value={supDebt} format={fmtUZS} /></span><span class="n">Harajat {isToday ? 'bugun' : 'shu kuni'}: {fmtUZS(expToday)}</span></div>}
        </div>
      )}

      {boss && <ControlFold day={day} dEnd={dEnd} />}

      <div class="cols" style="gap:10px">
        <Fold id="home-out" title={`Tayyor mahsulot, ${isToday ? 'bugun' : dayKey(day)}`} summary={prodRows.length ? `${prodRows.length} xil · ${fmtInt(sum(prodRows.map((p) => p.dona)))} dona · ${fmtVol(outVolToday)}` : 'hali kiritilmagan'}>
          <Seg small value={unit} onChange={setUnit} options={[['m3', 'm³'], ['metr', 'metr'], ['dona', 'dona']]} />
          {prodRows.length ? prodRows.map((p) => (
            <div key={p.name} style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:6px 0;border-bottom:1px solid var(--line-2)">
              <span style="font-weight:500">{p.name}</span><b class="num">{showU(p)}</b>
              <div class="bar" style="grid-column:1/-1"><span style={`width:${Math.round(((p as any)[key] / maxP) * 100)}%`} /></div>
            </div>
          )) : <Empty title="Hali tayyor mahsulot kiritilmagan" text={can(r, 'outputs') ? 'Arradan chiqqan taxta va bruslarni kiriting.' : undefined} />}
          {prodRows.length > 0 && <div class="row between small muted"><span>Jami{doneToday && doneOut ? `, chiqim ${pct(doneOut, doneToday)}%` : ''}</span><b class="num" style="color:var(--ink)">{showU({ dona: sum(prodRows.map((p) => p.dona)), vol: outVolToday, len: sum(prodRows.map((p) => p.len)) })}</b></div>}
        </Fold>

        <Fold id="home-open" title="Arrada hozir" summary={openBatches.length ? `${openBatches.length} ta partiya · ${fmtVol(openVol)}` : 'bo‘sh'}>
          {can(r, 'outputs') && openBatches.length > 0 && <button class="btn sm" style="align-self:flex-start" onClick={() => go('saw')}>Arra sexi</button>}
          {openBatches.length ? openBatches.slice(0, 6).map((b) => (
            <button key={b.id} class="li" onClick={() => go('saw')}>
              <span class="t">{maps.value.machines.get(b.machineId)?.name || 'Stanok'}: {b.count} dona</span><span class="v bluec">{fmtVol(b.vol)}</span>
              <span class="s">{b.workers.map((w) => maps.value.employees.get(w)?.name).filter(Boolean).join(', ')}</span><span class="vs">{fmtRel(b.at)}</span>
            </button>
          )) : <Empty title="Arrada partiya yo‘q" />}
        </Fold>

        {can(r, 'clients', 'read') && (
          <Fold id="home-debts" title="Qarzdorlar" summary={debtors.length ? `${debtors.length} mijoz · ${fmtUZS(debtTotal)}${odIds.size ? ` · ${odIds.size} tasi muddati o‘tgan` : ''}` : 'nasiya yo‘q'}>
            <button class="btn sm" style="align-self:flex-start" onClick={() => go('debts')}>Hammasi</button>
            {debtors.length ? debtors.slice(0, 6).map((x) => (
              <button key={x.id} class="li" onClick={() => go('clients/' + x.id)}>
                <span class="t">{maps.value.clients.get(x.id)?.name}</span><span class="v debt">{fmtBal(x.b)}</span>
                {odIds.has(x.id) && <span class="s debt" style="font-weight:600">Muddati o‘tgan</span>}
              </button>
            )) : <Empty title="Nasiya yo‘q" />}
          </Fold>
        )}

        {boss && (
          <Fold id="home-journal" title="Amallar jurnali" summary={journal(db.value)[0] ? `oxirgisi ${fmtTime(journal(db.value)[0].t)}: ${journal(db.value)[0].text}` : 'hali amal yo‘q'}>
            <button class="btn sm" style="align-self:flex-start" onClick={() => go('journal')}>Hammasi</button>
            <JournalMini />
          </Fold>
        )}
      </div>
    </Shell>
  );
}

/** Admin nazorat paneli: audit holati, kassa, bank, foyda, ombor qiymati, zaxira */
/** Sotuvchi: o‘z savdosi (tanlangan kun), eng ko‘p sotgani va kam qolgan mahsulotlar */
function MySales({ day, dEnd }: { day: number; dEnd: number }) {
  const me = session.value!;
  const rr = rate.value;
  const mine = live(db.value.sales).filter((s) => s.by === me.uid && s.at >= day && s.at <= dEnd);
  const tot = sum(mine.map((s) => convert(s.total, s.cur, 'UZS', s.rate100 || rr)));
  const debt = sum(mine.map((s) => convert(s.debt, s.cur, 'UZS', s.rate100 || rr)));
  const by = new Map<string, number>();
  for (const s of mine) for (const it of s.items) by.set(it.productId, (by.get(it.productId) || 0) + it.dona);
  const pm = maps.value.products;
  const lows = lowStock(db.value);
  const isToday = day === startOfDay(Date.now());
  return (
    <section class="panel stack" style="gap:10px">
      <div class="sec-h"><h2>Mening savdom: {isToday ? 'bugun' : fmtLong(day)}</h2><button class="btn pri sm" onClick={() => go('sales/new')}><Icon name="sale" size={16} />Sotuv</button></div>
      <div class="figs">
        <div class="fig"><span class="l">Sotdim</span><span class="b">{fmtUZS(tot)}</span><span class="n">{mine.length} ta sotuv</span></div>
        <div class="fig"><span class="l">Shundan nasiyaga</span><span class={'b' + (debt ? ' debt' : '')}>{fmtUZS(debt)}</span></div>
      </div>
      {by.size > 0 && <div class="small">{[...by.entries()].map(([id, q]) => `${pm.get(id)?.name || ''} ${fmtQ(pm.get(id), q)}`).join(' · ')}</div>}
      {lows.length > 0 && <div class="alert warn">Kam qolgan: {lows.slice(0, 8).map((x) => `${x.product.name} (${fmtQ(x.product, x.left)})`).join(', ')}</div>}
    </section>
  );
}

/** Arrachi telefonni ochganda birinchi ko‘radigani: yukdan olganini belgilash va tayyor mahsulot */
function SawyerActions() {
  return (
    <section class="panel stack no-print" style="gap:8px" aria-label="Arrachi amallari">
      <div class="row" style="gap:8px">
        <button class="btn pri lg grow" onClick={() => openDialog('batch')}><Icon name="saw" size={20} />Yukdan oldim</button>
        <button class="btn lg grow" onClick={() => openDialog('output')}><Icon name="out" size={20} />Tayyor mahsulot</button>
      </div>
      <span class="small muted">Kelgan yukdan qaysi o‘lchamdan nechta olganingizni “Yukdan oldim” bilan belgilang. Admin ham belgilay oladi.</span>
    </section>
  );
}

/** Arrachi: bugun (tanlangan kun) qaysi mahsulotdan qancha chiqardi va qancha ish haqi oldi */
function MyWork({ day, dEnd }: { day: number; dEnd: number }) {
  const me = session.value;
  const e = me?.empId ? maps.value.employees.get(me.empId) : undefined;
  if (!e) return <div class="alert warn">Hodim kartangiz bog‘lanmagan, shuning uchun ish haqingiz ko‘rinmaydi. Admin: Sozlamalar → Foydalanuvchilar → sizni tahrirlab “Hodim kartasi”ni tanlasin.</div>;
  const isToday = day === startOfDay(Date.now());
  const t = payroll(db.value, e, day, dEnd);
  const mo = payroll(db.value, e, startOfMonth(day), dEnd);
  const pm = maps.value.products;
  return (
    <section class="panel stack" style="gap:10px">
      <div class="sec-h"><h2>Mening ishim: {isToday ? 'bugun' : fmtLong(day)}</h2></div>
      <div class="figs">
        <div class="fig"><span class="l">{isToday ? 'Bugungi' : 'Shu kungi'} ish haqi</span><span class="b">{fmtUZS(t.base)}</span><span class="n">{payUnitsText(e.basis, t.units)}</span></div>
        <div class="fig"><span class="l">Shu oy hisoblandi</span><span class="b">{fmtUZS(mo.earned)}</span>{(mo.bonus || mo.fine) ? <span class="n">bonus {fmtUZS(mo.bonus)}, jarima {fmtUZS(mo.fine)}</span> : null}</div>
      </div>
      {t.lines && t.lines.length > 0 ? (
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Mahsulot</th><th class="r">Dona</th><th class="r">Haq</th></tr></thead>
          <tbody>{t.lines.map((l) => <tr key={l.productId}><td>{pm.get(l.productId)?.name || '—'}</td><td class="r">{fmtInt(Math.round(l.dona * 10) / 10)}</td><td class="r"><b>{fmtUZS(l.sum)}</b></td></tr>)}</tbody>
          <tfoot><tr><td>Jami</td><td class="r">{fmtInt(Math.round(t.units))}</td><td class="r">{fmtUZS(t.base)}</td></tr></tfoot></table></div>
      ) : e.basis === 'product' ? <Empty title="Hali mahsulot kiritilmagan" text="Arradan chiqqan mahsulotni kiritsangiz, ish haqi shu yerda o‘zi chiqadi." /> : null}
      {t.missing && t.missing.length > 0 && <div class="alert warn">Bu mahsulotlarga arrachi haqi belgilanmagan: {t.missing.map((id) => pm.get(id)?.name).join(', ')}. Adminga ayting.</div>}
      {e.basis === 'product' && <p class="small muted" style="margin:0">Hisob: har mahsulotning arrachi haqi × chiqargan soningiz (metr yoki m³ bo‘lsa — shu bo‘yicha). Partiyada bir necha kishi bo‘lsa, teng bo‘linadi.</p>}
    </section>
  );
}

/** Ochiq buyruqlar: arrachi telefonni ochishi bilan nima qilishini ko‘radi */
function OrdersStrip() {
  const r = role.value;
  const me = session.value;
  if (!me) return null;
  const st = [...orderStats(db.value).values()].filter((x) => x.order.status === 'open' && !x.complete);
  const vis = new Set(visibleOrders(st.map((x) => x.order), { role: r, empId: me.empId, machineIds: me.machineIds }).map((o) => o.id));
  const list = st.filter((x) => vis.has(x.order.id)).sort((a, b) => a.order.at - b.order.at);
  if (!list.length) return null;
  const m = maps.value;
  return (
    <section class="stack no-print" style="gap:8px">
      <div class="sec-h"><h2>{r === 'arrachi' ? 'Sizga buyruq' : 'Ochiq buyruqlar'}: {list.length} ta</h2><button class="btn sm" onClick={() => go('saw')}>Arra sexi</button></div>
      {list.slice(0, 4).map((x) => (
        <button key={x.order.id} class="li" onClick={() => go('saw')}>
          <span class="t">{x.order.raw || rawLabel(m.loads.get(x.order.loadId))}, {x.order.inCount ? `${x.order.inCount} dona (${fmtVol(x.order.inVol)})` : fmtVol(x.order.inVol)}</span><span class="v bluec">{Math.round(x.pct * 100)}%</span>
          <span class="s">→ {x.lines.map((l) => `${m.products.get(l.line.productId)?.name || '—'} ${fmtInt(l.line.dona)} dona`).join(', ')}</span><span class="vs">{fmtRel(x.order.at)}</span>
        </button>
      ))}
    </section>
  );
}

/** Nazorat: yopiq holatda ham asosiysi ko‘rinadi (audit holati, sof foyda, kassa) */
function ControlFold({ day, dEnd }: { day: number; dEnd: number }) {
  const st = auditStatus();
  const p = profit(db.value, day, dEnd);
  const t = tills(db.value);
  return <Fold id="home-control" title="Nazorat: foyda, kassa, audit" summary={`${STATUS[st.level].t} · sof foyda ${fmtUZS(p.net)} · naqd ${fmtUZS(t.cash.UZS)}`}><ControlPanel day={day} dEnd={dEnd} /></Fold>;
}

function ControlPanel({ day, dEnd }: { day: number; dEnd: number }) {
  const d = db.value;
  const st = auditStatus();
  const t = tills(d);
  const p = profit(d, day, dEnd);
  const inv = inventoryValue(d);
  const bk = lastBackup.value;
  const bkOk = bk && Date.now() - bk.at < 2 * DAY;
  const lows = lowStock(d);
  const latest = st.open.slice().sort((a, b) => (a.severity === 'critical' ? -1 : 1) - (b.severity === 'critical' ? -1 : 1) || b.seenAt - a.seenAt).slice(0, 3);
  return (
    <section class="stack" style="gap:10px">
      <button class="btn sm" style="align-self:flex-start" onClick={() => go('audit')}>Audit va kassa</button>
      <button class="panel row" style={`border:0;background:${STATUS[st.level].bg};cursor:pointer;text-align:left;color:var(--ink);gap:12px`} onClick={() => go('audit')}>
        <span class="sync-dot" style={`width:16px;height:16px;background:${STATUS[st.level].c}`} />
        <span class="grow" style="display:flex;flex-direction:column"><b>{STATUS[st.level].t}</b><span class="small">Ochiq nomuvofiqlik: {st.open.length}{st.crit ? `, shundan kritik ${st.crit}` : ''}. Zaxira: {bk ? fmtDateTime(bk.at) : 'hali yo‘q'}{bkOk ? '' : ' (yangilang)'}</span></span>
        <Icon name="chevR" size={18} />
      </button>
      {latest.length > 0 && <div class="list">{latest.map((i) => <div key={i.id} class="kv"><span class={i.severity === 'critical' ? 'debt' : ''}>{i.title}</span><span class="small muted" style="font-weight:400">{i.diff || ''}</span></div>)}</div>}
      <LotWarnings compact />
      {lows.length > 0 && <button class="alert warn row" style="cursor:pointer;text-align:left;gap:10px;border:0;font:inherit;color:inherit" onClick={() => go('stock')}><Icon name="warn" size={18} /><span class="grow">Kam qolgan: {lows.slice(0, 6).map((x) => `${x.product.name} (${fmtQ(x.product, x.left)})`).join(', ')}{lows.length > 6 ? ` va yana ${lows.length - 6} ta` : ''}</span><Icon name="chevR" size={18} /></button>}
      <div class="figs">
        <div class="fig"><span class="l">Tushum</span><span class="b">{fmtUZS(p.revenue)}</span><span class="n">yalpi foyda {fmtUZS(p.gross)}</span></div>
        <div class="fig"><span class="l">Harajat + ish haqi</span><span class="b">{fmtUZS(p.expenses + p.payroll)}</span><span class="n">soliq {fmtUZS(p.tax)}</span></div>
        <div class="fig"><span class="l">Sof foyda</span><span class={'b' + (p.net < 0 ? ' debt' : '')}>{fmtUZS(p.net)}</span><span class="n">shu kun</span></div>
        <div class="fig"><span class="l">Naqd kassa</span><span class={'b' + (t.cash.UZS < 0 ? ' debt' : '')}>{fmtUZS(t.cash.UZS)}</span><span class="n">{t.cash.USD ? fmtAmt('USD', t.cash.USD) : '$0'}</span></div>
        <div class="fig"><span class="l">Bank</span><span class="b">{fmtUZS(t.bank.UZS)}</span><span class="n">{t.bank.USD ? fmtAmt('USD', t.bank.USD) : '$0'}</span></div>
        <div class="fig"><span class="l">Ombor qiymati</span><span class="b">{fmtUZS(inv.total)}</span><span class="n">mahsulot {fmtUZS(inv.products)}, {raw()} {fmtUZS(inv.logs)}</span></div>
      </div>
    </section>
  );
}

function JournalMini() {
  const rows = journal(db.value).slice(0, 6);
  if (!rows.length) return <Empty title="Hali amal yo‘q" />;
  return <div class="list">{rows.map((j) => <div key={j.key} style="display:grid;grid-template-columns:48px minmax(0,1fr);gap:10px;padding:8px 0;border-bottom:1px solid var(--line-2)"><b class="small muted">{fmtTime(j.t)}</b><div><div style="font-size:14px;line-height:1.4">{j.text}</div><div class="small muted">{j.who}</div></div></div>)}</div>;
}

