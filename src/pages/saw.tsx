import { useEffect, useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Empty, toast, ask, useMore, Seg, Fold } from '../ui/kit';
import { Icon, Blade } from '../ui/icons';
import { HourBars } from '../ui/wall';
import { db, update, voidDoc } from '../data/store';
import { role, session, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps, activeMachines, activeEmployees, activeProducts } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { batchStats, live, hourly, payroll, orderStats, visibleOrders, rawLabel, sawFlow, outLines, perPiece, type OrderStat } from '../domain/calc';
import { fmtVol, fmtUZS, fmtScaled, fmtInt, fmtLen, mulDivRound, sum, pct as pctTxt } from '../lib/num';
import { startOfDay, DAY, fmtRel, durationText, fmtTime, startOfMonth } from '../lib/dates';
import { raw, Raw } from '../lib/words';
import { stdReport, stdInText, stdPay, stdPiece, stdOutVol } from '../domain/standards';
import type { Standard } from '../data/types';

const pct = (a: number, b: number) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);
/** Ishbay haqi asosi: qisqa nomi va birligi */
export const BASIS_SHORT: Record<string, string> = { product: 'mahsulot turiga qarab', dona: 'tayyor mahsulot donasi', log_dona: 'arralangan yog‘och donasi', m3_log: 'arralangan yog‘och m³', m3_out: 'tayyor mahsulot m³' };
export const payUnitsText = (basis: string | undefined, units: number) => (basis === 'dona' || basis === 'product' ? `${fmtInt(Math.round(units))} dona mahsulot` : basis === 'log_dona' ? `${fmtInt(Math.round(units * 10) / 10)} dona yog‘och` : fmtVol(units));
/** 1 dona yog‘ochdan necha dona (bir xonali kasr bilan) */
const per1 = (n: number, logs: number) => (logs ? String(Math.round((n / logs) * 10) / 10).replace('.', ',') : '—');

/** Buyruq kartasi: nima kiradi → nima chiqadi, reja va haqiqat */
function OrderCard({ s }: { s: OrderStat }) {
  const r = role.value;
  const o = s.order;
  const m = maps.value;
  const load = m.loads.get(o.loadId);
  const who = o.workers.map((w) => m.employees.get(w)?.name).filter(Boolean).join(', ') || 'Istalgan arrachi';
  const lastOpen = s.openBatches.slice().sort((a, b) => b.at - a.at)[0];
  // Hisob donada: buyruqdagi yog‘och soni (eski buyruqlarda — hajmdan), 1 dona hajmi; haqiqat — tugagan partiyalardan
  const d = db.value;
  const inCount = o.inCount || 0;
  const piece = inCount ? Math.round(o.inVol / inCount) : 0;
  const doneB = live(d.batches).filter((b) => b.orderId === o.id && b.status === 'done');
  const doneLogs = doneB.reduce((a, b) => a + b.count, 0);
  const doneIds = new Set(doneB.map((b) => b.id));
  const doneOut = new Map<string, number>();
  for (const out of live(d.outputs)) if (doneIds.has(out.batchId)) doneOut.set(out.productId, (doneOut.get(out.productId) || 0) + out.dona);
  const close = async () => {
    if (!s.complete && !(await ask({ title: 'Buyruqni yopish', text: 'Buyruq hali to‘liq bajarilmagan. Baribir yopasizmi?', ok: 'Yopish' }))) return;
    await update('orders', o.id, { status: 'done', doneAt: Date.now() });
    await logEvent('buyruq', `Buyruq yopildi: ${o.raw || rawLabel(load)} ${fmtVol(o.inVol)}, bajarildi ${Math.round(s.pct * 100)}%`);
    toast('Buyruq yopildi');
  };
  const cancel = async () => {
    const reason = await ask({ title: 'Buyruqni bekor qilish', text: `Arraga berilgan ${raw()} va kiritilgan mahsulot o‘z joyida qoladi. Yozuv jurnalda saqlanadi.`, input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('orders', o.id, reason); await logEvent('bekor', `Buyruq bekor qilindi: ${reason}`); toast('Buyruq bekor qilindi');
  };
  return (
    <article class="panel order stack" aria-label="Buyruq">
      <div class="row between" style="gap:8px">
        <div style="display:flex;flex-direction:column;min-width:0"><b style="font-size:16px">{who}</b><span class="small muted">{o.machineId ? (m.machines.get(o.machineId)?.name || 'Stanok') + ' · ' : ''}{fmtRel(o.at)}{o.byName ? `, ${o.byName}` : ''}</span></div>
        {s.complete ? <span class="chip ok"><Icon name="check" size={14} />Bajarildi</span> : <span class="chip saw">{Math.round(s.pct * 100)}%</span>}
      </div>
      <div class="io io-in">
        <span class="small muted">Kiradi: xom yog‘och</span>
        <b>{o.raw || rawLabel(load)}</b>
        {inCount ? <>
          <div class="row between small"><span>Buyruq: <b>{fmtInt(inCount)} dona</b> ({fmtVol(o.inVol, 3)})</span><span>Berildi: <b>{fmtInt(s.givenCount)} / {fmtInt(inCount)} dona</b></span></div>
          <div class="bar"><span style={`width:${pct(s.givenCount, inCount)}%;background:var(--bark)`} /></div>
          <span class="small muted">1 dona = {fmtVol(piece, 4)} · 1 m³ da {piece ? String(Math.round((1e9 / piece) * 100) / 100).replace('.', ',') : '—'} dona · berilgani {fmtVol(s.givenVol, 3)}</span>
        </> : <>
          <div class="row between small"><span>Buyruq: <b>{fmtVol(o.inVol)}</b></span><span>Arraga berildi: <b>{fmtVol(s.givenVol)}</b>{s.givenCount ? ` (${s.givenCount} ta)` : ''}</span></div>
          <div class="bar"><span style={`width:${pct(s.givenVol, o.inVol)}%;background:var(--bark)`} /></div>
        </>}
      </div>
      <div class="io io-out">
        <span class="small muted">Chiqadi: tayyor mahsulot</span>
        {s.lines.map((ln) => {
          const p = m.products.get(ln.line.productId);
          return (
            <div key={ln.line.productId} class="stack" style="gap:4px">
              <div class="row between" style="gap:8px;flex-wrap:nowrap"><b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{p?.name || '—'}</b><span class="nowrap"><b>{fmtInt(ln.factDona)}</b> / {fmtInt(ln.line.dona)} dona</span></div>
              <div class="bar"><span style={`width:${pct(ln.factDona, ln.line.dona)}%`} /></div>
              <span class="small muted">Reja: {fmtVol(ln.line.vol, 3)} · {fmtLen(ln.line.dona * (p?.l || 0))}{ln.done ? ' · bajarildi' : ` · qoldi ${fmtInt(ln.leftDona)} dona`}</span>
              {inCount > 0 && <span class="small per-log">1 dona yog‘ochdan: kutilgan <b>{per1(ln.line.dona, inCount)}</b> dona{doneLogs ? <>, haqiqatda <b class={(doneOut.get(ln.line.productId) || 0) / doneLogs < ln.line.dona / inCount - 0.05 ? 'debt' : ''}>{per1(doneOut.get(ln.line.productId) || 0, doneLogs)}</b> ({fmtInt(doneLogs)} dona tugagan)</> : ''}</span>}
            </div>
          );
        })}
        {s.extra.length > 0 && <span class="small muted">Buyruqdan tashqari: {s.extra.map((x) => `${m.products.get(x.productId)?.name || '—'} ${fmtInt(x.dona)} dona`).join(', ')}</span>}
      </div>
      {o.note && <div class="small">Izoh: {o.note}</div>}
      <div class="row" style="gap:6px">
        {can(r, 'batches') && <button class={'btn sm' + (inCount && s.givenCount >= inCount ? '' : ' pri')} onClick={() => openDialog('batch', { orderId: o.id })}><Icon name="saw" size={16} />{Raw()} berish</button>}
        {can(r, 'outputs') && lastOpen && <button class="btn sm" onClick={() => openDialog('output', { batchId: lastOpen.id })}><Icon name="out" size={16} />Mahsulot kiritish</button>}
        {isBoss(r) && <button class="btn sm ghost" onClick={close}>Yopish</button>}
        {isBoss(r) && <button class="btn sm ghost danger" onClick={cancel}>Bekor</button>}
      </div>
    </article>
  );
}

/** Kesish standartlari va "bitta yog‘ochdan nima chiqdi" hisoboti */
function Standards({ period, setPeriod }: { period: 'day' | 'week' | 'month'; setPeriod: (v: 'day' | 'week' | 'month') => void }) {
  const r = role.value;
  const d = db.value;
  const pm = maps.value.products;
  const stds = live(d.standards).filter((x) => x.active).sort((a, b) => a.name.localeCompare(b.name));
  const day = startOfDay(Date.now());
  const from = period === 'day' ? day : period === 'week' ? day - 6 * DAY : startOfMonth(Date.now());
  const rep = new Map(stdReport(d, from, Date.now()).map((x) => [x.std.id, x]));
  const edit = can(r, 'standards');
  const archive = async (s: Standard) => {
    if (!(await ask({ title: 'Standartni olib tashlash', text: `“${s.name}” ro‘yxatdan olinadi. Avvalgi arralash yozuvlari va hisobotlar o‘zgarmaydi.`, ok: 'Olib tashlash', danger: true }))) return;
    await update('standards', s.id, { active: false }); await logEvent('standart', `Standart olib tashlandi: ${s.name}`); toast('Olib tashlandi');
  };
  return (
    <section class="stack" style="gap:8px">
      <div class="sec-h"><h2>Bitta yog‘ochdan nima chiqadi</h2>
        <div class="row" style="gap:6px"><Seg small value={period} onChange={setPeriod} label="Davr" options={[['day', 'Bugun'], ['week', '7 kun'], ['month', 'Shu oy']]} />{edit && <button class="btn sm ghost" onClick={() => openDialog('standard')}><Icon name="plus" size={16} />Standart</button>}</div></div>
      {stds.length ? (
        <div class="cols" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:12px">
          {stds.map((s) => {
            const x = rep.get(s.id);
            const inV = stdPiece(s), outV = stdOutVol(s, pm), pay = stdPay(s, pm);
            return (
              <article key={s.id} class="panel stack" style="gap:8px" aria-label={`Standart ${s.name}`}>
                <div class="row between" style="gap:8px;flex-wrap:nowrap"><b style="min-width:0;overflow:hidden;text-overflow:ellipsis">{s.name}</b>{x ? <span class="chip saw">{fmtInt(x.inCount)} dona</span> : <span class="chip neutral">bu davrda yo‘q</span>}</div>
                <div class="io io-in"><span class="small muted">1 dona yog‘och</span><b>{stdInText(s)}</b></div>
                <div class="io io-out stack" style="gap:2px">
                  <span class="small muted">Chiqadi{x ? `: standart / shu davrda 1 donadan` : ''}</span>
                  {(x ? x.outs : s.outs.map((o) => ({ productId: o.productId, perPlan: o.n, perFact: 0, plan: 0, fact: 0 }))).map((o) => (
                    <div key={o.productId} class="row between" style="gap:8px;flex-wrap:nowrap">
                      <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{pm.get(o.productId)?.name || '—'}</span>
                      <span class="nowrap"><b>{o.perPlan}</b> dona{x ? <> / <b class={o.perFact < o.perPlan ? 'debt' : ''}>{String(o.perFact).replace('.', ',')}</b></> : ''}</span>
                    </div>
                  ))}
                </div>
                <span class="small muted">{inV ? `Chiqim ${pctTxt(outV, inV)}%. ` : ''}Arrachi haqi: {pay ? `${fmtUZS(pay)} / 1 dona yog‘och` : 'belgilanmagan'}</span>
                {x && <span class="small">Shu davrda: {fmtInt(x.inCount)} dona ({fmtVol(x.inVol, 3)}) → {x.outs.filter((o) => o.fact).map((o) => `${fmtInt(o.fact)} ${(pm.get(o.productId)?.name || '').split(' ')[0]}`).join(', ') || 'mahsulot kiritilmagan'}{x.outs.some((o) => o.fact !== o.plan) ? ` (reja ${x.outs.map((o) => fmtInt(o.plan)).join(' / ')})` : ''}, chiqim {String(Math.round(x.yieldPct * 1000) / 10).replace('.', ',')}%</span>}
                {edit && <div class="row" style="gap:6px"><button class="btn sm" onClick={() => openDialog('cut', { stdId: s.id })}><Icon name="plank" size={16} />Arraladim</button><button class="btn sm ghost" onClick={() => openDialog('standard', { id: s.id })}>Tahrirlash</button>{isBoss(r) && <button class="btn sm ghost danger" onClick={() => archive(s)}>Olib tashlash</button>}</div>}
              </article>
            );
          })}
        </div>
      ) : (
        <Empty title="Kesish standarti yo‘q" text="Bir marta yozing: 1 dona yog‘och (masalan 6 m, 15×15 sm) nechta mahsulotga bo‘linadi. Keyin har safar ro‘yxatdan tanlanadi va hisobot shu yerda chiqadi." action={edit && <button class="btn pri" onClick={() => openDialog('standard')}>Standart yozish</button>} />
      )}
    </section>
  );
}

export function SawPage() {
  const r = role.value;
  const me = session.value!;
  const d = db.value;
  const [, tick] = useState(0);
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day');
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t); }, []);
  const bs = batchStats(d);
  // "1 dona yog‘ochdan: 4 dona Taxta…, 1 dona Brus…" (yakunlangan partiya bo‘yicha o‘rtacha)
  const piece = (bid: string, count: number) => {
    const pp = perPiece(outLines(d, live(d.outputs).filter((o) => o.batchId === bid)), count);
    return pp.length ? `. 1 dona ${raw()}dan: ${pp.map((x) => `${String(x.dona).replace('.', ',')} dona ${maps.value.products.get(x.productId)?.name || ''}`).join(', ')}` : '';
  };
  const day = startOfDay(Date.now());
  const batches = live(d.batches);
  const machines = activeMachines.value.filter((m) => !me.machineIds?.length || me.machineIds.includes(m.id));
  const outsToday = live(d.outputs).filter((o) => o.at >= day);
  const todayOut = sum(outsToday.map((o) => o.vol));
  const todayLogs = sum(batches.filter((b) => b.at >= day).map((b) => b.vol));
  const hrs = hourly(d, day, day + DAY - 1);
  const nowH = new Date().getHours();
  const bars = hrs.slice(7, 20).map((h, k) => ({ label: String(7 + k), v: 7 + k > nowH ? null : h.outVol }));
  const done = batches.filter((b) => b.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const [shownDone, more] = useMore(done, 15);
  const pieceWorkers = activeEmployees.value.filter((e) => e.pay === 'ishbay' && (isBoss(r) || e.id === me.empId || r === 'omborchi'));
  const ost = orderStats(d);
  const openOrders = [...ost.values()].filter((x) => x.order.status === 'open').sort((a, b) => a.order.at - b.order.at);
  const vis = new Set(visibleOrders(openOrders.map((x) => x.order), { role: r, empId: me.empId, machineIds: me.machineIds }).map((o) => o.id));
  const myOrders = openOrders.filter((x) => vis.has(x.order.id));
  const from = period === 'day' ? day : period === 'week' ? day - 6 * DAY : startOfMonth(Date.now());
  const flow = sawFlow(d, from, Date.now());
  const pm = maps.value.products;
  const canCut = can(r, 'batches') && can(r, 'outputs');
  // Mahsulot kiritilmay yopilgan partiyalar (ish haqi va chiqim noto‘g‘ri chiqadi)
  const noOut = done.filter((b) => (bs.get(b.id)?.outDona || 0) === 0);
  const reopen = async (id: string) => {
    if (!(await ask({ title: 'Partiyani qayta ochish', text: 'Partiya yana “arrada” bo‘ladi: chiqqan mahsulotni kiritib, keyin yana yopasiz.', ok: 'Qayta ochish' }))) return;
    await update('batches', id, { status: 'open', doneAt: null }); await logEvent('partiya', 'Partiya qayta ochildi'); toast('Partiya qayta ochildi: endi mahsulot kiritish mumkin');
  };
  const voidBatch = async (id: string) => {
    if (live(d.outputs).some((o) => o.batchId === id)) { toast('Bu partiyadan mahsulot kiritilgan. Avval o‘sha yozuvlarni bekor qiling.', true); return; }
    const reason = await ask({ title: 'Partiyani bekor qilish', text: `${Raw()} omborga qaytadi. Yozuv jurnalda qoladi.`, input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('batches', id, reason); await logEvent('bekor', `Partiya bekor qilindi: ${reason}`); toast('Bekor qilindi');
  };

  return (
    <Shell title="Arra sexi" sub={`Bugun: ${fmtVol(todayLogs)} ${raw()} berildi, ${fmtVol(todayOut)} tayyor`}>
      <div class="row">
        {canCut && <button class="btn pri" onClick={() => openDialog('cut')}><Icon name="plank" size={18} />Arraladim</button>}
        {can(r, 'orders') && <button class="btn" onClick={() => openDialog('order')}><Icon name="journal" size={18} />Arrachiga buyruq</button>}
        {can(r, 'batches') && <button class="btn" onClick={() => openDialog('batch')}><Icon name="saw" size={18} />{Raw()}ni arraga berish</button>}
        {can(r, 'outputs') && <button class="btn" onClick={() => openDialog('output')}><Icon name="out" size={18} />Tayyor mahsulot kiritish</button>}
      </div>

      <Fold id="saw-std" title="Kesish standartlari" summary={`${live(d.standards).filter((x) => x.active).length} ta · 1 dona yog‘ochdan nima chiqadi`}>
        <Standards period={period} setPeriod={setPeriod} />
      </Fold>


      {(myOrders.length > 0 || isBoss(r)) && (
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>Buyruqlar</h2>{isBoss(r) && <button class="btn sm ghost" onClick={() => openDialog('recipe')}><Icon name="plus" size={16} />Andoza</button>}</div>
          {myOrders.length ? (
            <div class="cols" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr));gap:12px">{myOrders.map((s) => <OrderCard key={s.order.id} s={s} />)}</div>
          ) : (
            <Empty title="Ochiq buyruq yo‘q" text="Arrachiga qaysi xom yog‘ochdan qancha arralab, nima chiqarishni buyruq qilib bering. U telefonida ko‘radi." action={can(r, 'orders') && <button class="btn pri" onClick={() => openDialog('order')}>Birinchi buyruqni berish</button>} />
          )}
        </section>
      )}

      <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))">
        {machines.map((m) => {
          const open = batches.filter((b) => b.machineId === m.id && b.status === 'open').sort((a, b) => a.at - b.at);
          const today = sum(batches.filter((b) => b.machineId === m.id && b.status === 'done' && (b.doneAt || 0) >= day).map((b) => b.vol));
          return (
            <div key={m.id} class="panel stack" style="gap:10px">
              <div class="row" style="gap:10px;flex-wrap:nowrap">
                <Blade spin={open.length > 0} color={open.length ? 'var(--blue)' : 'var(--line)'} />
                <div class="grow" style="display:flex;flex-direction:column"><b style="font-size:16px">{m.name}</b><span class="small muted">{m.kind}</span></div>
                {open.length ? <span class="chip saw">Arrada</span> : <span class="chip neutral">Bo‘sh</span>}
              </div>
              {open.map((b) => {
                const st = bs.get(b.id)!;
                const pctOut = b.vol ? Math.min(100, Math.round((st.outVol / b.vol) * 100)) : 0;
                const byP = new Map<string, number>();
                for (const o of live(d.outputs)) if (o.batchId === b.id) byP.set(o.productId, (byP.get(o.productId) || 0) + o.dona);
                return (
                  <div key={b.id} class="stack" style="gap:8px;padding-top:8px;border-top:1px solid var(--line-2)">
                    <div class="row between small" style="gap:6px"><span><b>{rawLabel(maps.value.loads.get(b.loadId), b.rows)}</b>: {b.count} dona, {fmtVol(b.vol)}{b.orderId ? ', buyruq bo‘yicha' : ''}</span><span class="muted nowrap">{fmtTime(b.at)} dan, {durationText(Date.now() - b.at)}</span></div>
                    <div class="bar sweep" style="height:10px;background:var(--blue-soft)"><span style={`width:${pctOut}%;background:var(--blue)`} /></div>
                    <div class="row between small"><span class="muted">{b.workers.map((w) => maps.value.employees.get(w)?.name).filter(Boolean).join(', ') || '—'}</span><span>Chiqdi: <b>{fmtVol(st.outVol)}</b> ({st.outDona} dona, {pctOut}%)</span></div>
                    {(() => { const sd = b.stdId && !b.orderId ? d.standards.find((x) => x.id === b.stdId) : undefined; return sd ? (
                      <div class="small std-expect">Standart “{sd.name}”: {sd.outs.filter((o) => o.n > 0).map((o) => `${(pm.get(o.productId)?.name || '').split(' ')[0]} ${fmtInt(byP.get(o.productId) || 0)} / ${fmtInt(o.n * b.count)}`).join(', ')} dona (1 donadan {sd.outs.filter((o) => o.n > 0).map((o) => o.n).join(' + ')})</div>
                    ) : null; })()}
                    {byP.size > 0 && <div class="row" style="gap:6px">{[...byP.entries()].map(([pid, n]) => <span key={pid} class="chip ready">{pm.get(pid)?.name || '—'}: {fmtInt(n)} dona</span>)}</div>}
                    <div class="row" style="gap:6px">
                      {can(r, 'outputs') && <button class="btn sm pri" onClick={() => openDialog('output', { batchId: b.id })}>Tayyor kiritish</button>}
                      {can(r, 'batches') && <button class="btn sm" onClick={() => openDialog('closeBatch', { batchId: b.id })}>Partiya tugadi</button>}
                      {isBoss(r) && <button class="btn sm ghost danger" onClick={() => voidBatch(b.id)}>Bekor</button>}
                    </div>
                  </div>
                );
              })}
              <div class="row between small muted"><span>Bugun arralandi</span><b style="color:var(--ink)">{fmtVol(today)}</b></div>
            </div>
          );
        })}
        {!machines.length && <Empty title="Stanok qo‘shilmagan" text="Sozlamalarda stanoklarni qo‘shing." action={isBoss(r) && <button class="btn pri" onClick={() => openDialog('machine')}>Stanok qo‘shish</button>} />}
      </div>

      <Fold id="saw-flow" title="Arradan nima o‘tdi" summary={`${period === 'day' ? 'bugun' : period === 'week' ? '7 kun' : 'shu oy'}: kirdi ${fmtInt(flow.inCount)} dona (${fmtVol(flow.inVol)}), chiqdi ${fmtInt(sum(flow.outs.map((x) => x.dona)))} dona (${fmtVol(flow.outVol)})`}>
        <Seg small value={period} onChange={setPeriod} label="Davr" options={[['day', 'Bugun'], ['week', '7 kun'], ['month', 'Shu oy']]} />
        <div class="cols" style="gap:12px">
          <div class="panel stack flow-in" style="gap:6px">
            <h3 class="io-h"><span class="dot raw" />Kirdi: xom yog‘och</h3>
            {flow.ins.length ? (
              <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Turi va o‘lchami</th><th class="r">Soni</th><th class="r">m³</th></tr></thead>
                <tbody>{flow.ins.map((x) => <tr key={x.label}><td>{x.label}</td><td class="r">{fmtInt(x.count)} ta</td><td class="r">{fmtVol(x.vol, 3, false)}</td></tr>)}</tbody>
                <tfoot><tr><td>Jami</td><td class="r">{fmtInt(flow.inCount)} ta</td><td class="r">{fmtVol(flow.inVol, 3, false)}</td></tr></tfoot></table></div>
            ) : <span class="muted small">Bu davrda arraga xom yog‘och berilmagan.</span>}
          </div>
          <div class="panel stack flow-out" style="gap:6px">
            <h3 class="io-h"><span class="dot ready" />Chiqdi: tayyor mahsulot</h3>
            {flow.outs.length ? (
              <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Mahsulot</th><th class="r">Dona</th><th class="r">Metr</th><th class="r">m³</th></tr></thead>
                <tbody>{flow.outs.map((x) => <tr key={x.productId}><td>{pm.get(x.productId)?.name || '—'}</td><td class="r">{fmtInt(x.dona)}</td><td class="r">{fmtLen(x.len, false)}</td><td class="r">{fmtVol(x.vol, 3, false)}</td></tr>)}</tbody>
                <tfoot><tr><td>Jami</td><td class="r">{fmtInt(sum(flow.outs.map((x) => x.dona)))}</td><td class="r">{fmtLen(sum(flow.outs.map((x) => x.len)), false)}</td><td class="r">{fmtVol(flow.outVol, 3, false)}</td></tr></tfoot></table></div>
            ) : <span class="muted small">Bu davrda tayyor mahsulot kiritilmagan.</span>}
            {flow.inVol > 0 && flow.outVol > 0 && <span class="small muted">Xom yog‘ochdan chiqim: {fmtScaled(mulDivRound(flow.outVol, 1000, flow.inVol), 1)}% (davrdagi ochiq partiyalar ham hisobda)</span>}
          </div>
        </div>
      </Fold>

      <Fold id="saw-hours" title="Bugun soat bo‘yicha" summary={`tayyor mahsulot ${fmtVol(todayOut)}`}>
        <HourBars data={bars} nowIdx={nowH - 7} fmt={(v) => fmtScaled(mulDivRound(v, 1, 1e8), 1)} />
      </Fold>

      {pieceWorkers.length > 0 && (() => {
        const rows = pieceWorkers.map((e) => ({ e, t: payroll(d, e, day, day + DAY - 1), mo: payroll(d, e, startOfMonth(Date.now()), Date.now()) }));
        return (
          <Fold id="saw-pay" title="Ishbay haqi" summary={`bugun ${fmtUZS(sum(rows.map((x) => x.t.base)))} · shu oy ${fmtUZS(sum(rows.map((x) => x.mo.earned)))}`}>
            {rows.map(({ e, t, mo }) => <a key={e.id} href={'#/staff/' + e.id} class="li"><span class="t">{e.name}</span><span class="v">{fmtUZS(t.base)}</span><span class="s">{payUnitsText(e.basis, t.units)} bugun · {BASIS_SHORT[e.basis || 'm3_log']}</span><span class="vs">oy: {fmtUZS(mo.earned)}</span></a>)}
          </Fold>
        );
      })()}
      <Fold id="saw-done" title="Yakunlangan partiyalar" summary={`${done.length} ta${noOut.length ? ` · ${noOut.length} tasidan mahsulot kiritilmagan` : ''}`}>
        {shownDone.length ? shownDone.map((b) => {
          const st = bs.get(b.id)!;
          const empty = st.outDona === 0;
          return <div key={b.id} class={'li' + (empty ? ' warn-li' : '')} style="cursor:default"><span class="t">{maps.value.machines.get(b.machineId)?.name}: {rawLabel(maps.value.loads.get(b.loadId), b.rows)}, {b.count} dona {fmtVol(b.vol)}</span><span class="v">{String(Math.round(st.yieldPct * 1000) / 10).replace('.', ',')}%</span><span class="s">{fmtRel(b.doneAt || b.at)}, mahsulot {fmtVol(st.outVol)}, otxod {fmtVol(st.waste)}{piece(b.id, b.count)}{empty ? <b class="debt"> · mahsulot kiritilmagan</b> : null}</span><span class="vs">{can(r, 'outputs') && isBoss(r) ? <button class="btn sm ghost" onClick={() => reopen(b.id)}>Qayta ochish</button> : 'chiqim'}</span></div>;
        }) : <Empty title="Hali yakunlangan partiya yo‘q" />}
        {more}
      </Fold>
    </Shell>
  );
}
