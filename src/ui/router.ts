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
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { route.value = parse(); window.scrollTo(0, 0); });

export function go(path: string) {
  const h = '#/' + path.replace(/^#?\/?/, '');
  if (location.hash === h) route.value = parse(); else location.hash = h;
}
export const back = (fallback = 'home') => { if (history.length > 1) history.back(); else go(fallback); };
