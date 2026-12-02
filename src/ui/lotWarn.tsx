/* Ogohlantirish: bir mahsulotning tannarxi har xil partiyalari omborda alohida turibdi.
   Masalan: eski yukdan taxta qolgan, yangi yuk qimmatroq keldi — ikkalasi aralashtirilmaydi, sotuvda alohida narxda chiqadi.
   Eski partiya tugagach ogohlantirish o‘zi yo‘qoladi. */
import { db } from '../data/store';
import { role } from '../data/auth';
import { isBoss } from '../data/perm';
import { maps } from './hooks';
import { openDialog } from './dialog';
import { Icon } from './icons';
import { lotAlerts, lotPrice, lotUnitCost, type LotAlert } from '../domain/lots';
import { fmtAmt, fmtUZS } from '../lib/num';
import { fmtQ, isGoods, unitOf } from '../lib/units';

const sign = (bp: number) => `${bp > 0 ? '+' : bp < 0 ? '−' : ''}${String(Math.abs(Math.round(bp / 10)) / 10).replace('.', ',')}%`;

export function LotWarnings({ alerts, compact, productId }: { alerts?: LotAlert[]; compact?: boolean; productId?: string }) {
  const all = (alerts || lotAlerts(db.value)).filter((a) => !productId || a.productId === productId);
  if (!all.length) return null;
  const pm = maps.value.products;
  const boss = isBoss(role.value);
  return (
    <section class="alert warn stack" style="gap:8px" aria-label="Tannarxi har xil partiyalar">
      <b class="row" style="gap:8px"><Icon name="layers" size={18} />Tannarxi har xil partiyalar alohida turibdi{all.length > 1 ? `: ${all.length} ta mahsulot` : ''}</b>
      {!compact && <span class="small">Oldingi kirimdan qoldiq bor, yangisi boshqa narxda keldi. Sotuvda har partiya alohida narxda chiqadi; eskisi tugagach faqat yangisi qoladi.</span>}
      {all.slice(0, compact ? 4 : 50).map((a) => {
        const p = pm.get(a.productId);
        if (!p) return null;
        const g = isGoods(p);
        return (
          <div key={a.productId} class="stack" style="gap:2px;padding-top:6px;border-top:1px solid color-mix(in srgb, currentColor 18%, transparent)">
            <div class="row between" style="gap:8px"><b>{p.name}{p.spec ? `, ${p.spec}` : ''}</b><span class="small">tannarx farqi <b>{sign(a.diffBp)}</b></span></div>
            {a.lots.map((l, i) => (
              <span key={l.id} class="small">{l.no}-partiya{i === a.lots.length - 1 ? ' (yangi)' : ''}: {fmtQ(p, l.qty)}, tannarx {fmtUZS(lotUnitCost(l, g))} / {unitOf(p)}, sotuv {fmtAmt(p.cur, lotPrice(p, l, i === a.lots.length - 1))}</span>
            ))}
            {boss && <button class="btn sm" style="align-self:flex-start;margin-top:4px" onClick={() => openDialog('lotPrice', { productId: a.productId })}><Icon name="tag" size={16} />Narx belgilash</button>}
          </div>
        );
      })}
      {compact && all.length > 4 && <span class="small">Yana {all.length - 4} ta: Ombor bo‘limida.</span>}
    </section>
  );
}
