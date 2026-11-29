/* Sinxronlash testi soxta server bilan: yuborish tartibi, navbatdan chiqish, rad etilgan yozuv, serverdan kelgan o‘zgarish */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { openStore, put, db, pendingKeys, setActor } from '../src/data/store';
import { setFbModule, startSync, stopSync, sync } from '../src/data/sync';

(globalThis as any).window = globalThis;
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
(globalThis as any).addEventListener = () => {};
(globalThis as any).removeEventListener = () => {};

function fakeServer(opts: { deny?: string[] } = {}) {
  const store = new Map<string, any>();
  const order: string[] = [];
  const listeners = new Map<string, (docs: any[], max: number) => void>();
  let clock = 1000;
  const fb: any = {
    pushDoc: async (col: string, d: any) => {
      if (opts.deny?.includes(col)) { const e: any = new Error('denied'); e.code = 'permission-denied'; throw e; }
      if (col !== 'users' && !store.has('users/u1')) { const e: any = new Error('no user'); e.code = 'permission-denied'; throw e; }
      order.push(col);
      store.set(col + '/' + d.id, { ...d, sv: ++clock });
    },
    listen: (col: string, _since: number, onDocs: any) => { listeners.set(col, onDocs); return () => listeners.delete(col); },
    errCode: (e: any) => e?.code || String(e)
  };
  return { fb, store, order, emit: (col: string, docs: any[]) => listeners.get(col)?.(docs, ++clock) };
}
const flush = () => new Promise((r) => setTimeout(r, 450));

describe('sinxronlash', () => {
  it('avval foydalanuvchi, keyin qurilma, keyin boshqalar yuboriladi', async () => {
    await openStore('s1');
    setActor({ uid: 'u1', name: 'A', dev: 'd1' });
    await put('sales', { clientId: null, items: [], cur: 'UZS', total: 1, discount: 0, rate100: 1, pays: [], debt: 0 });
    await put('devices', { id: 'u1_d1', uid: 'u1', devId: 'd1', ok: true });
    await put('users', { id: 'u1', name: 'A', login: 'a', role: 'egasi', active: true });
    const s = fakeServer();
    setFbModule(s.fb);
    startSync('egasi');
    await flush();
    expect(s.order.slice(0, 2)).toEqual(['users', 'devices']);
    expect(pendingKeys().length).toBe(0);
    expect(s.store.size).toBe(3);
    stopSync();
  });
  it('server rad etgan yozuv navbatda qoladi va holat xato bo‘ladi', async () => {
    await openStore('s2');
    setActor({ uid: 'u1', name: 'A', dev: 'd1' });
    await put('users', { id: 'u1', name: 'A', login: 'a', role: 'egasi', active: true });
    const s = fakeServer({ deny: ['expenses'] });
    setFbModule(s.fb);
    await put('expenses', { cat: 'x', cur: 'UZS', amt: 5, method: 'naqd', rate100: 1 });
    startSync('egasi');
    await flush();
    expect(pendingKeys().some((k) => k.startsWith('expenses/'))).toBe(true);
    expect(sync.value.status).toBe('error');
    stopSync();
  });
  it('boshqa qurilmadan kelgan yozuv bazaga tushadi', async () => {
    await openStore('s3');
    setActor({ uid: 'u1', name: 'A', dev: 'd1' });
    const s = fakeServer();
    setFbModule(s.fb);
    startSync('egasi');
    await flush();
    s.emit('clients', [{ id: 'cX', at: 5, v: 5, by: 'u2', dev: 'd2', name: 'Boshqa qurilmadan', active: true }]);
    await flush();
    expect(db.value.clients.map((c) => c.name)).toContain('Boshqa qurilmadan');
    expect(pendingKeys()).not.toContain('clients/cX');
    stopSync();
  });
});
vi.useRealTimers();
