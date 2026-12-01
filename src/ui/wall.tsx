/* Yuk devori: yuk mashinasining orqasidan ko‘rinadigan g‘o‘lalar toretsi.
   Arradan o‘tgani bo‘shaydi (uzuq chiziq), arradagisi ko‘k bo‘r belgisi bilan, qolgani halqalari bilan. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { M3 } from '../lib/num';
import { raw, Raw } from '../lib/words';

export interface WallProps { inVol: number; doneVol: number; openVol: number; maxRows?: number; label?: (unitM3: number) => void }

function seeded(seed: number) { let s = seed % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export function Wall({ inVol, doneVol, openVol, maxRows = 6 }: WallProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const small = w < 520;
  const pitch = small ? 44 : 58, d0 = small ? 37 : 50, rowH = small ? 37 : 50;
  const cols = Math.max(4, Math.floor((w - pitch / 2) / pitch));
  const maxN = cols * maxRows;
  const totalM3 = inVol / M3;
  // 1 doira necha m³: devor iloji boricha to‘la, lekin qatorlar sonidan oshmasin
  const UNITS = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
  const unit = UNITS.find((u) => totalM3 / u <= maxN) || Math.ceil(totalM3 / maxN);
  const n = inVol > 0 ? Math.max(1, Math.round(totalM3 / unit)) : 0;
  let done = Math.min(n, Math.round(doneVol / M3 / unit));
  let saw = openVol > 0 ? Math.max(1, Math.round(openVol / M3 / unit)) : 0;
  if (done + saw > n) done = Math.max(0, n - saw);
  saw = Math.min(saw, n - done);

  // qatorlar pastdan yuqoriga: to‘liq qator, keyin bittasi kam (siljigan), ...
  const rows: number[] = [];
  let left = n;
  for (let r = 0; left > 0; r++) { const c = r % 2 ? cols - 1 : cols; rows.push(Math.min(c, left)); left -= c; }
  const H = rows.length * rowH + 12;
  const pos: { x: number; y: number; d: number; r: number }[] = [];
  const rnd = seeded(7919);
  rows.forEach((cnt, r) => {
    const full = r % 2 ? cols - 1 : cols;
    const off = (r % 2 ? pitch / 2 : 0) + ((full - cnt) * pitch) / 2;
    for (let j = 0; j < cnt; j++) {
      const d = Math.round(d0 - 4 + rnd() * 8);
      pos.push({ x: Math.round(off + j * pitch + (pitch - d) / 2), y: Math.round(H - 12 - (r + 1) * rowH + (rowH - d) / 2), d, r });
    }
  });
  // yuqori qatordan pastga, chapdan o‘ngga: arraga avval ustidagi g‘o‘lalar olinadi
  pos.sort((a, b) => b.r - a.r || a.x - b.x);
  const width = cols * pitch;

  return (
    <div ref={ref} style="width:100%;flex:1 1 300px;max-width:760px">
      {w > 0 && (
        <div class="wall" style={`width:${width}px;height:${Math.max(H, 60)}px;max-width:100%`} role="img"
          aria-label={n ? `Yuk devori: ${n} ta doira, har biri taxminan ${unit} m³. ${done} tasi arradan o‘tgan, ${saw} tasi arrada, ${n - done - saw} tasi omborda.` : `Omborda ${raw()} yo‘q`}>
          {pos.map((p, k) => {
            const st = k < done ? 'done' : k < done + saw ? 'saw' : 'raw';
            const r2 = seeded(k * 31 + 11);
            const ra = (2.6 + r2() * 1.6) * (p.d / 40);
            const style = `left:${p.x}px;top:${p.y}px;width:${p.d}px;height:${p.d}px;--cx:${Math.round(40 + r2() * 20)}%;--cy:${Math.round(40 + r2() * 20)}%;--ra:${ra.toFixed(1)}px;--rb:${(ra + 1.3).toFixed(1)}px;animation-delay:${Math.min(k * 12, 500)}ms`;
            return (
              <div key={k} class={'log enter ' + st} style={style}>
                {st === 'saw' && <svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8 8 L32 32 M32 8 L8 32" stroke="var(--blue)" stroke-width="6" stroke-linecap="round" fill="none" /></svg>}
              </div>
            );
          })}
          {!n && <div style="position:absolute;inset:0 0 12px;display:grid;place-items:center;font-weight:600;opacity:.75">Omborda {raw()} yo‘q</div>}
          <div class="bed" />
        </div>
      )}
      {n > 0 && <div class="small" style="margin:6px 0 0;opacity:.8">1 doira ≈ {String(unit).replace('.', ',')} m³</div>}
    </div>
  );
}

/** Soatlik ustunlar */
export function HourBars({ data, height = 110, nowIdx = -1, color = 'var(--ink)', fmt }: { data: { label: string; v: number | null }[]; height?: number; nowIdx?: number; color?: string; fmt: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.v || 0));
  const cols = `repeat(${data.length}, minmax(0, 1fr))`;
  return (
    <div style={`color:${color}`}>
      <div class="hours" style={`grid-template-columns:${cols};height:${height}px`}>
        {data.map((d, i) => (
          <div class="col" key={i}>
            {d.v !== null && d.v > 0 && <em>{fmt(d.v)}</em>}
            {d.v === null ? <i class="future" /> : <i class={i === nowIdx ? 'now' : ''} style={`height:${Math.max(3, Math.round(((d.v || 0) / max) * (height - 22)))}px;animation-delay:${i * 30}ms`} />}
          </div>
        ))}
      </div>
      <div class="hours-x" style={`grid-template-columns:${cols};margin-top:4px`}>{data.map((d, i) => <span key={i}>{d.label}</span>)}</div>
    </div>
  );
}
