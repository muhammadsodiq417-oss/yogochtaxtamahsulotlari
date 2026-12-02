import { signal } from '@preact/signals';

const parse = () => {
  const h = (typeof location !== 'undefined' ? location.hash : '').replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const q: Record<string, string> = {};
  if (qs) for (const p of qs.split('&')) { const [k, v] = p.split('='); q[decodeURIComponent(k)] = decodeURIComponent(v || ''); }
  return { parts: parts.length ? parts : ['home'], q };
};

export const route = signal(parse());
const motionOk = () => typeof matchMedia === 'undefined' || !matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Sahifa almashinuvi: brauzer qo‘llasa — silliq o‘tish (eski sahifa so‘nadi, yangisi ko‘tariladi) */
function applyRoute(next = parse()) { route.value = next; window.scrollTo(0, 0); }
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => {
  type VT = { ready?: Promise<unknown>; finished?: Promise<unknown>; updateCallbackDone?: Promise<unknown> };
  const d = document as Document & { startViewTransition?: (cb: () => Promise<unknown> | void) => VT };
  if (d.startViewTransition && motionOk() && !document.hidden && !document.querySelector('.scrim')) {
    try {
      // Yangi sahifa chizilgach o‘tish boshlanadi; kadr kelmasa ham 60 ms da davom etadi
      // Manzil hozir o‘qiladi: tez-tez bosilsa ham har bir sahifa o‘z navbatida chiziladi (oraliq sahifa tashlab ketilmaydi)
      const next = parse();
      const vt = d.startViewTransition(() => { applyRoute(next); return new Promise((r) => { requestAnimationFrame(() => r(null)); setTimeout(() => r(null), 60); }); });
      // Tez-tez bosilganda oldingi o‘tish bekor bo‘ladi — bu xato emas
      const quiet = () => undefined;
      vt?.ready?.catch(quiet); vt?.finished?.catch(quiet); vt?.updateCallbackDone?.catch(quiet);
      return;
    } catch { /* oddiy o‘tish */ }
  }
  applyRoute();
});

export function go(path: string) {
  const h = '#/' + path.replace(/^#?\/?/, '');
  if (location.hash === h) route.value = parse(); else location.hash = h;
}
export const back = (fallback = 'home') => { if (history.length > 1) history.back(); else go(fallback); };
