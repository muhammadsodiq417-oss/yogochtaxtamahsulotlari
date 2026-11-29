import { useEffect, useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Empty, toast, ask, useMore } from '../ui/kit';
import { Icon, Blade } from '../ui/icons';
import { HourBars } from '../ui/wall';
import { db, voidDoc } from '../data/store';
import { role, session, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps, activeMachines, activeEmployees } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { batchStats, live, hourly, payroll } from '../domain/calc';
import { fmtVol, fmtUZS, fmtScaled, mulDivRound, sum } from '../lib/num';
import { startOfDay, DAY, fmtRel, durationText, fmtTime, startOfMonth } from '../lib/dates';

export function SawPage() {
  const r = role.value;
  const me = session.value!;
  const d = db.value;
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t); }, []);
  const bs = batchStats(d);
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
  const voidBatch = async (id: string) => {
    if (live(d.outputs).some((o) => o.batchId === id)) { toast('Bu partiyadan mahsulot kiritilgan. Avval o‘sha yozuvlarni bekor qiling.', true); return; }
    const reason = await ask({ title: 'Partiyani bekor qilish', text: 'G‘o‘lalar omborga qaytadi. Yozuv jurnalda qoladi.', input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('batches', id, reason); await logEvent('bekor', `Partiya bekor qilindi: ${reason}`); toast('Bekor qilindi');
  };

  return (
    <Shell title="Arra sexi" sub={`Bugun: ${fmtVol(todayLogs)} g‘o‘la berildi, ${fmtVol(todayOut)} tayyor`}>
      <div class="row">
        {can(r, 'batches') && <button class="btn pri" onClick={() => openDialog('batch')}><Icon name="saw" size={18} />G‘o‘lani arraga berish</button>}
        {can(r, 'outputs') && <button class="btn" onClick={() => openDialog('output')}><Icon name="out" size={18} />Tayyor mahsulot kiritish</button>}
      </div>
      <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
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
                return (
                  <div key={b.id} class="stack" style="gap:8px;padding-top:8px;border-top:1px solid var(--line-2)">
                    <div class="row between small"><span>{b.count} g‘o‘la, {fmtVol(b.vol)}{b.rows?.length ? ` (${b.rows.map((x) => `${x.d} sm × ${x.n}`).join(', ')})` : ''}</span><span class="muted nowrap">{fmtTime(b.at)} dan, {durationText(Date.now() - b.at)}</span></div>
                    <div class="bar sweep" style="height:10px;background:var(--blue-soft)"><span style={`width:${pctOut}%;background:var(--blue)`} /></div>
                    <div class="row between small"><span class="muted">{b.workers.map((w) => maps.value.employees.get(w)?.name).filter(Boolean).join(', ') || '—'}</span><span>Chiqim: <b>{fmtVol(st.outVol)}</b> ({st.outDona} dona, {pctOut}%)</span></div>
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

      <section class="panel stack" style="gap:8px">
        <div class="sec-h"><h2>Bugun soat bo‘yicha tayyor mahsulot, m³</h2></div>
        <HourBars data={bars} nowIdx={nowH - 7} fmt={(v) => fmtScaled(mulDivRound(v, 1, 1e8), 1)} />
      </section>

      <div class="cols">
        {pieceWorkers.length > 0 && (
          <section class="stack" style="gap:8px">
            <div class="sec-h"><h2>Ishbay haqi</h2><span class="small muted">bugun / shu oy</span></div>
            {pieceWorkers.map((e) => {
              const t = payroll(d, e, day, day + DAY - 1), mo = payroll(d, e, startOfMonth(Date.now()), Date.now());
              return <div key={e.id} class="li" style="cursor:default"><span class="t">{e.name}</span><span class="v">{fmtUZS(t.base)}</span><span class="s">{e.basis === 'dona' ? `${Math.round(t.units)} dona` : fmtVol(t.units)} bugun</span><span class="vs">oy: {fmtUZS(mo.earned)}</span></div>;
            })}
          </section>
        )}
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>Yakunlangan partiyalar</h2></div>
          {shownDone.length ? shownDone.map((b) => {
            const st = bs.get(b.id)!;
            return <div key={b.id} class="li" style="cursor:default"><span class="t">{maps.value.machines.get(b.machineId)?.name}: {b.count} g‘o‘la {fmtVol(b.vol)}</span><span class="v">{Math.round(st.yieldPct * 1000) / 10}%</span><span class="s">{fmtRel(b.doneAt || b.at)}, mahsulot {fmtVol(st.outVol)}, otxod {fmtVol(st.waste)}</span><span class="vs">chiqim</span></div>;
          }) : <Empty title="Hali yakunlangan partiya yo‘q" />}
          {more}
        </section>
      </div>
    </Shell>
  );
}
