/* Yengil titrash (haptik). Android: navigator.vibrate. iPhone Safari vibrate ni qo‘llamaydi:
   iOS 18+ da yashirin "switch" katakchasini bosish tizim haptikasini beradi. Hech biri bo‘lmasa — jim. */
let lbl: HTMLLabelElement | null = null;
let last = 0;

function iosSwitch(): HTMLLabelElement {
  if (lbl && lbl.isConnected) return lbl;
  lbl = document.createElement('label');
  lbl.setAttribute('aria-hidden', 'true');
  lbl.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
  const inp = document.createElement('input');
  inp.type = 'checkbox';
  inp.setAttribute('switch', '');
  inp.tabIndex = -1;
  lbl.appendChild(inp);
  document.body.appendChild(lbl);
  return lbl;
}

export function haptic(kind: 'tap' | 'ok' | 'warn' = 'tap'): void {
  try {
    const now = Date.now();
    if (now - last < 40) return;          // ketma-ket bosishda "g‘ijillamasin"
    last = now;
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.vibrate === 'function') { nav.vibrate(kind === 'warn' ? [25, 60, 25] : kind === 'ok' ? 18 : 8); return; }
    if (typeof document === 'undefined') return;
    // Matn yozilayotganda fokusni olib qo‘ymaslik uchun faqat bosish paytida ishlatiladi
    const ae = document.activeElement as HTMLElement | null;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && (ae as HTMLInputElement).type !== 'checkbox') return;
    const l = iosSwitch();
    l.click();
    if (kind === 'warn') setTimeout(() => l.click(), 110);
  } catch { /* titrash bo‘lmasa ham ilova ishlaydi */ }
}

/** Tanlash tugmalari bosilganda yengil titraydi (butun ilova uchun bitta tinglovchi) */
const TAP = 'button.cat-tile, .seg button, button.chip, .plan-pick button, .stepper button, .fold-h, .bnav a, .bnav button, .fab, .btn.pri';
export function installHaptics(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('click', (e) => {
    const t = e.target as Element | null;
    const b = t && t.closest ? (t.closest(TAP) as HTMLButtonElement | null) : null;
    if (b && !b.disabled) haptic(b.classList.contains('pri') ? 'ok' : 'tap');
  }, { capture: true, passive: true });
}
