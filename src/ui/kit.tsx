import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Icon } from './icons';
import { curScale, fmtInt, fmtScaled, parseDec, type Cur } from '../lib/num';
import { RANGE_LABELS, rangeOf, toDateInput, fromDateInput, type Range, type RangeKey, DAY } from '../lib/dates';

/* ---------- Xabarlar (toast) ---------- */
const toasts = signal<{ id: number; text: string; bad?: boolean }[]>([]);
let tid = 0;
export function toast(text: string, bad = false) {
  const id = ++tid;
  toasts.value = [...toasts.value.slice(-1), { id, text, bad }];
  setTimeout(() => { toasts.value = toasts.value.filter((t) => t.id !== id); }, bad ? 5200 : 2800);
}
export function Toasts() {
  return <div class="toasts" role="status" aria-live="polite">{toasts.value.map((t) => <div key={t.id} class={'toast' + (t.bad ? ' bad' : '')}>{!t.bad && <Icon name="check" size={18} />}{t.text}</div>)}</div>;
}

/* ---------- Varaq (pastdan chiqadigan oyna) ---------- */
export function Sheet({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ComponentChildren; footer?: ComponentChildren; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, []);
  return (
    <div class="scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div class="grab" />
        <div class="sheet-h"><h3>{title}</h3><button class="icon-btn" aria-label="Yopish" onClick={onClose}><Icon name="close" /></button></div>
        <div class="sheet-b">{children}</div>
        {footer && <div class="sheet-f">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- Tasdiqlash oynasi ---------- */
interface AskOpts { title: string; text?: string; ok?: string; danger?: boolean; input?: string; placeholder?: string }
let askSeq = 0;
const askState = signal<(AskOpts & { resolve: (v: string | null) => void; id: number }) | null>(null);
export const ask = (o: AskOpts) => new Promise<string | null>((resolve) => { askState.value = { ...o, resolve, id: ++askSeq }; });
export function AskHost() {
  const a = askState.value;
  if (!a) return null;
  // har so‘rov o‘z holati bilan (key) — kiritilgan matn effekt bilan tozalanib ketmaydi
  return <AskSheet key={a.id} a={a} />;
}
function AskSheet({ a }: { a: AskOpts & { resolve: (v: string | null) => void } }) {
  const [val, setVal] = useState('');
  const done = (v: string | null) => { askState.value = null; a.resolve(v); };
  return (
    <Sheet title={a.title} onClose={() => done(null)} footer={<>
      <button class="btn" onClick={() => done(null)}>Bekor qilish</button>
      <button class={'btn ' + (a.danger ? 'danger' : 'pri')} disabled={!!a.input && !val.trim()} onClick={() => done(a.input ? val.trim() : 'ok')}>{a.ok || 'Tasdiqlash'}</button>
    </>}>
      {a.text && <p style="margin:0;line-height:1.5">{a.text}</p>}
      {a.input && <Field label={a.input}><input class="inp" autoFocus value={val} placeholder={a.placeholder} onInput={(e) => setVal((e.target as HTMLInputElement).value)} /></Field>}
    </Sheet>
  );
}

/* ---------- Maydonlar ---------- */
export function Field({ label, hint, err, children, style }: { label?: string; hint?: string; err?: string; children: ComponentChildren; style?: any }) {
  return <label class="field" style={style}>{label}{children}{err ? <span class="err">{err}</span> : hint ? <span class="hint">{hint}</span> : null}</label>;
}

/** Butun yoki kasr son kiritish. value — 10^scale ga ko‘paytirilgan butun son */
export function NumInput({ value, onValue, scale = 0, unit, placeholder, id, bad, autoFocus, maxDec }: { value: number | null; onValue: (v: number | null) => void; scale?: number; unit?: string; placeholder?: string; id?: string; bad?: boolean; autoFocus?: boolean; maxDec?: number }) {
  const show = (v: number | null) => (v === null || v === undefined || Number.isNaN(v) ? '' : scale ? fmtScaled(v, scale, maxDec ?? scale, true) : fmtInt(v)).replace(/ /g, ' ');
  const [text, setText] = useState(show(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current && parseDec(text, scale) !== value) setText(show(value)); }, [value]);
  const inp = (
    <input id={id} class={'inp' + (bad ? ' bad' : '')} inputMode={scale ? 'decimal' : 'numeric'} autoComplete="off" placeholder={placeholder} value={text} autoFocus={autoFocus}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; const v = parseDec(text, scale); setText(show(v)); }}
      onInput={(e) => { const t = (e.target as HTMLInputElement).value; setText(t); onValue(parseDec(t, scale)); }} />
  );
  return unit ? <div class="unit-inp">{inp}<span class="u">{unit}</span></div> : inp;
}

/** Pul: valyutaga qarab masshtab */
export function MoneyInput({ value, onValue, cur, id, bad, placeholder }: { value: number | null; onValue: (v: number | null) => void; cur: Cur; id?: string; bad?: boolean; placeholder?: string }) {
  return <NumInput id={id} value={value} onValue={onValue} scale={curScale(cur)} unit={cur === 'USD' ? '$' : 'so‘m'} bad={bad} placeholder={placeholder} />;
}

export function Stepper({ value, onValue, min = 0, id }: { value: number; onValue: (v: number) => void; min?: number; id?: string }) {
  return (
    <div class="stepper">
      <button type="button" aria-label="Kamaytirish" onClick={() => onValue(Math.max(min, value - 1))}>−</button>
      <input id={id} inputMode="numeric" value={String(value)} onInput={(e) => { const n = parseInt((e.target as HTMLInputElement).value.replace(/\D/g, '') || '0', 10); onValue(Math.max(min, n)); }} />
      <button type="button" aria-label="Ko‘paytirish" onClick={() => onValue(value + 1)}>+</button>
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, small, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; small?: boolean; label?: string }) {
  return <div class={'seg' + (small ? ' sm' : '')} role="group" aria-label={label}>{options.map(([v, l]) => <button type="button" key={v} class={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Select({ value, onChange, options, id, placeholder }: { value: string; onChange: (v: string) => void; options: [string, string][]; id?: string; placeholder?: string }) {
  return (
    <select id={id} class="inp" value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

/** Qidiruvli tanlash (mijoz, ta'minotchi) */
export function Picker({ value, onChange, items, placeholder, onAdd, addLabel }: { value: string; onChange: (id: string) => void; items: { id: string; name: string; sub?: string }[]; placeholder: string; onAdd?: (name: string) => void; addLabel?: string }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const cur = items.find((x) => x.id === value);
  const ql = q.trim().toLowerCase();
  const list = items.filter((x) => !ql || x.name.toLowerCase().includes(ql) || (x.sub || '').toLowerCase().includes(ql)).slice(0, 30);
  if (!open && cur) return (
    <button type="button" class="inp" style="display:flex;align-items:center;justify-content:space-between;text-align:left;cursor:pointer" onClick={() => setOpen(true)}>
      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{cur.name}{cur.sub ? <span class="muted small"> {cur.sub}</span> : null}</span><Icon name="chevD" size={18} />
    </button>
  );
  return (
    <div class="stack" style="gap:6px">
      <input class="inp" placeholder={placeholder} value={q} autoFocus={open} onFocus={() => setOpen(true)} onInput={(e) => { setQ((e.target as HTMLInputElement).value); setOpen(true); }} />
      {open && (
        <div class="panel" style="padding:4px 8px;max-height:260px;overflow-y:auto">
          {list.map((x) => <button type="button" key={x.id} class="li" style="grid-template-columns:1fr" onClick={() => { onChange(x.id); setOpen(false); setQ(''); }}><span class="t">{x.name}</span>{x.sub && <span class="s">{x.sub}</span>}</button>)}
          {!list.length && !onAdd && <div class="muted small" style="padding:10px">Topilmadi</div>}
          {onAdd && ql && !items.some((x) => x.name.toLowerCase() === ql) && <button type="button" class="li" style="grid-template-columns:1fr;color:var(--blue-ink)" onClick={() => { onAdd(q.trim()); setOpen(false); setQ(''); }}><span class="t">+ {addLabel || 'Qo‘shish'}: “{q.trim()}”</span></button>}
        </div>
      )}
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ComponentChildren }) {
  return <div class="empty"><b>{title}</b>{text && <span>{text}</span>}{action}</div>;
}

/** Sonning animatsiyali o‘zgarishi */
export function Count({ value, format }: { value: number; format: (v: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const a = from.current, b = value;
    if (a === b || reduce) { setShown(b); from.current = b; return; }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 450);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(a + (b - a) * e));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); from.current = b; };
  }, [value]);
  return <>{format(shown)}</>;
}

/** Ro‘yxatni bo‘lib ko‘rsatish (zaif telefonlarda tez ishlashi uchun) */
export function useMore<T>(items: T[], step = 40): [T[], ComponentChildren] {
  const [n, setN] = useState(step);
  useEffect(() => { setN(step); }, [items.length === 0]);
  const shown = items.slice(0, n);
  const btn = items.length > n ? <button class="btn sm more" onClick={() => setN(n + step)}>Yana {Math.min(step, items.length - n)} ta</button> : null;
  return [shown, btn];
}

/** Davr tanlash */
export function RangePick({ value, onChange, keys = ['today', 'yesterday', 'week', 'month', 'lastmonth'] }: { value: Range; onChange: (r: Range) => void; keys?: RangeKey[] }) {
  const [custom, setCustom] = useState(value.key === 'custom');
  return (
    <div class="stack" style="gap:8px">
      <div class="row" style="gap:6px">
        <Seg small value={custom ? 'custom' : value.key} options={[...keys.map((k) => [k, RANGE_LABELS[k]] as [RangeKey, string]), ['custom', 'Sana…']]} onChange={(k) => { if (k === 'custom') { setCustom(true); onChange({ ...value, key: 'custom' }); } else { setCustom(false); onChange(rangeOf(k)); } }} />
      </div>
      {custom && (
        <div class="row" style="gap:8px">
          <input class="inp" style="max-width:180px;height:42px" type="date" value={toDateInput(value.from)} onInput={(e) => { const t = fromDateInput((e.target as HTMLInputElement).value); if (t) onChange({ key: 'custom', from: t, to: Math.max(t + DAY - 1, value.to) }); }} />
          <span class="muted">—</span>
          <input class="inp" style="max-width:180px;height:42px" type="date" value={toDateInput(value.to)} onInput={(e) => { const t = fromDateInput((e.target as HTMLInputElement).value); if (t) onChange({ key: 'custom', from: Math.min(value.from, t), to: t + DAY - 1 }); }} />
        </div>
      )}
    </div>
  );
}

export function SearchBox({ value, onInput, placeholder = 'Qidirish' }: { value: string; onInput: (v: string) => void; placeholder?: string }) {
  return (
    <div class="unit-inp" style="flex:1;min-width:180px">
      <input class="inp" style="height:44px;padding-left:40px" placeholder={placeholder} value={value} onInput={(e) => onInput((e.target as HTMLInputElement).value)} />
      <span style="position:absolute;left:12px;color:var(--ink-3);display:flex"><Icon name="search" size={18} /></span>
    </div>
  );
}

export const Kv = ({ k, v, cls }: { k: ComponentChildren; v: ComponentChildren; cls?: string }) => <div class="kv"><span class="muted">{k}</span><span class={cls}>{v}</span></div>;
