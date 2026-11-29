import { signal } from '@preact/signals';

type T = 'auto' | 'light' | 'dark';
const read = (): T => { try { return (localStorage.getItem('yh-theme') as T) || 'auto'; } catch { return 'auto'; } };
export const theme = signal<T>(read());

export function applyTheme() {
  const t = theme.value;
  const dark = t === 'dark' || (t === 'auto' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', dark ? '#23150F' : '#EFC466');
}
export function setTheme(t: T) {
  theme.value = t;
  try { localStorage.setItem('yh-theme', t); } catch { /* */ }
  applyTheme();
}
if (typeof matchMedia !== 'undefined') matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
