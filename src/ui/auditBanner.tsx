import { db } from '../data/store';
import { Icon } from './icons';

export const STATUS = {
  ok: { c: 'var(--ok)', bg: 'var(--ok-soft)', t: 'Tekshirildi: nomuvofiqlik yo‘q' },
  warn: { c: 'var(--pine-2)', bg: 'var(--pine-soft)', t: 'E’tibor talab qiladi' },
  critical: { c: 'var(--debt)', bg: 'var(--debt-soft)', t: 'Kritik nomuvofiqlik bor' }
};

export function auditStatus() {
  const open = db.value.issues.filter((i) => i.status === 'open' && !i.void);
  const crit = open.filter((i) => i.severity === 'critical').length;
  return { open, crit, level: (crit ? 'critical' : open.length ? 'warn' : 'ok') as keyof typeof STATUS };
}

/** Admin uchun ogohlantirish chizig‘i (har sahifada) */
export function AuditBanner() {
  const s = auditStatus();
  if (s.level === 'ok') return null;
  return (
    <a href="#/audit" class="no-print" style={`display:flex;gap:10px;align-items:center;padding:10px 14px;border-radius:14px;background:${STATUS[s.level].bg};color:var(--ink);font-weight:500`}>
      <span class="sync-dot" style={`background:${STATUS[s.level].c};width:12px;height:12px`} />
      <span class="grow">{s.crit ? `${s.crit} ta kritik nomuvofiqlik` : `${s.open.length} ta ogohlantirish`} topildi. Audit bo‘limida ko‘ring.</span>
      <Icon name="chevR" size={18} />
    </a>
  );
}

