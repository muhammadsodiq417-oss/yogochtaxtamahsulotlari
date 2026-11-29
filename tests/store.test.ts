/* Lokal baza integratsiya testi (IndexedDB): yozish, qayta ochish, tahrir jurnali, bekor qilish, sinxron birlashtirish, zaxiradan tiklash */
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { openStore, put, putMany, update, voidDoc, applyRemote, importAll, db, pendingKeys, markSent, setActor, exportAll } from '../src/data/store';
import { clientBalances } from '../src/domain/calc';

describe('lokal baza', () => {
  it('yozuv saqlanadi va qayta ochilganda qaytadi', async () => {
    await openStore('t1');
    setActor({ uid: 'u1', name: 'Abdulla', dev: 'd1' });
    const c = await put('clients', { name: 'Akmal', active: true });
    expect(c.id).toBeTruthy();
    expect((c as any).by).toBe('u1');
    await openStore('t1');
    expect(db.value.clients.map((x) => x.name)).toEqual(['Akmal']);
    expect(pendingKeys()).toContain('clients/' + c.id);
  });
  it('tahrirda oldingi va yangi qiymat jurnalga yoziladi', async () => {
    await openStore('t2');
    setActor({ uid: 'u1', name: 'Abdulla', dev: 'd1' });
    const c = await put('clients', { name: 'Akmal', phone: '1', active: true });
    await update('clients', c.id, { phone: '2' });
    const log = db.value.log.find((l) => l.docId === c.id)!;
    expect(log.prev).toEqual({ phone: '1' });
    expect(log.next).toEqual({ phone: '2' });
    expect(log.by).toBe('u1');
  });
  it('bekor qilish o‘chirmaydi, sabab saqlanadi, hisobdan chiqadi', async () => {
    await openStore('t3');
    const s = await put('sales', { clientId: 'c1', items: [], cur: 'UZS', total: 100, discount: 0, rate100: 1, pays: [], debt: 100 });
    expect(clientBalances(db.value).get('c1')!.UZS).toBe(100);
    await voidDoc('sales', s.id, 'xato');
    expect(db.value.sales.length).toBe(1);
    expect(db.value.sales[0].voidReason).toBe('xato');
    expect(clientBalances(db.value).get('c1')?.UZS || 0).toBe(0);
    expect(db.value.log.some((l) => l.kind === 'bekor' && l.docId === s.id)).toBe(true);
  });
  it('bir nechta yozuv bitta tranzaksiyada', async () => {
    await openStore('t4');
    await putMany([{ col: 'clients', doc: { name: 'A', active: true } }, { col: 'suppliers', doc: { name: 'B', active: true } }]);
    await openStore('t4');
    expect(db.value.clients.length + db.value.suppliers.length).toBe(2);
  });
  it('serverdan kelgan eski versiya yuborilmagan yangi lokal o‘zgarishni bosmaydi', async () => {
    await openStore('t5');
    const c = await put('clients', { name: 'Eski', active: true });
    await update('clients', c.id, { name: 'Yangi' });
    const local = db.value.clients[0];
    await applyRemote('clients', [{ ...local, name: 'Server', v: local.v - 5 } as any]);
    expect(db.value.clients[0].name).toBe('Yangi');
    await applyRemote('clients', [{ ...local, name: 'Server2', v: local.v + 5 } as any]);
    expect(db.value.clients[0].name).toBe('Server2');
    expect(pendingKeys()).not.toContain('clients/' + c.id);
  });
  it('yuborilgach navbatdan chiqadi', async () => {
    await openStore('t6');
    const c = await put('clients', { name: 'X', active: true });
    await markSent('clients/' + c.id, c.v);
    expect(pendingKeys()).not.toContain('clients/' + c.id);
  });
  it('zaxiradan tiklash: yangiroq yozuv saqlanadi, yo‘qlari qo‘shiladi', async () => {
    await openStore('t7');
    const c = await put('clients', { name: 'Hozirgi', active: true });
    const snap = JSON.parse(JSON.stringify(exportAll()));
    snap.clients[0].name = 'Eski nusxa'; snap.clients[0].v = c.v - 10;
    snap.clients.push({ id: 'z1', at: 1, v: 1, by: 'u', dev: 'd', name: 'Yo‘qolgan', active: true });
    const n = await importAll(snap);
    expect(n).toBe(1);
    expect(db.value.clients.find((x) => x.id === c.id)!.name).toBe('Hozirgi');
    expect(db.value.clients.find((x) => x.id === 'z1')!.name).toBe('Yo‘qolgan');
  });
  it('bir vaqtda ko‘p yozuv (poyga) — hech biri yo‘qolmaydi', async () => {
    await openStore('t8');
    await Promise.all(Array.from({ length: 50 }, (_, i) => put('expenses', { cat: 'x', cur: 'UZS', amt: i + 1, method: 'naqd', rate100: 1 })));
    expect(db.value.expenses.length).toBe(50);
    expect(db.value.expenses.reduce((a, e) => a + e.amt, 0)).toBe(1275);
    await openStore('t8');
    expect(db.value.expenses.length).toBe(50);
    expect(new Set(db.value.expenses.map((e) => e.id)).size).toBe(50);
  });
});
