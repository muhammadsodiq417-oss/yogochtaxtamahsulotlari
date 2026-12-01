import type { Col, Role } from './types';

const ALL: Role[] = ['egasi', 'menejer', 'sotuvchi', 'omborchi', 'arrachi'];
const BOSS: Role[] = ['egasi', 'menejer'];

/** Kim o‘qiy oladi */
export const READ: Record<Col, Role[]> = {
  settings: ALL, rates: ALL, products: ALL, machines: ALL, employees: ALL, users: ALL, devices: ALL, log: BOSS,
  suppliers: ['egasi', 'menejer', 'omborchi'],
  clients: ['egasi', 'menejer', 'sotuvchi'],
  loads: ['egasi', 'menejer', 'omborchi', 'arrachi'],
  batches: ALL, outputs: ALL, adjusts: ALL,
  sales: ['egasi', 'menejer', 'sotuvchi', 'omborchi'],
  returns: ['egasi', 'menejer', 'sotuvchi', 'omborchi'],
  // Tovar kirimi: sotuvchi qoldiqni bilishi uchun o‘qiydi (kirim narxini ilova unga ko‘rsatmaydi)
  receipts: ['egasi', 'menejer', 'omborchi', 'sotuvchi'],
  clientPays: ['egasi', 'menejer', 'sotuvchi'],
  supplierPays: BOSS,
  expenses: ['egasi', 'menejer', 'sotuvchi'],
  attendance: ['egasi', 'menejer', 'omborchi'],
  salaryPays: BOSS,
  transfers: BOSS, cashCounts: BOSS, audits: BOSS, issues: BOSS,
  recipes: ALL, orders: ALL
};

/** Kim yangi yozuv qo‘sha oladi */
export const WRITE: Record<Col, Role[]> = {
  settings: BOSS, rates: BOSS, products: BOSS, machines: BOSS, employees: BOSS,
  users: ['egasi'], devices: ALL, log: ALL,
  suppliers: ['egasi', 'menejer', 'omborchi'],
  clients: ['egasi', 'menejer', 'sotuvchi'],
  loads: ['egasi', 'menejer', 'omborchi'],
  batches: ['egasi', 'menejer', 'omborchi', 'arrachi'],
  outputs: ['egasi', 'menejer', 'omborchi', 'arrachi'],
  adjusts: ['egasi', 'menejer', 'omborchi'],
  sales: ['egasi', 'menejer', 'sotuvchi'],
  returns: ['egasi', 'menejer', 'sotuvchi'],
  receipts: ['egasi', 'menejer', 'omborchi'],
  clientPays: ['egasi', 'menejer', 'sotuvchi'],
  supplierPays: BOSS,
  expenses: ['egasi', 'menejer', 'sotuvchi'],
  attendance: ['egasi', 'menejer', 'omborchi'],
  salaryPays: BOSS,
  transfers: BOSS, cashCounts: BOSS, audits: BOSS, issues: BOSS,
  // Andoza va buyruqni faqat egasi/menejer beradi; arrachi o‘qiydi va buyruq bo‘yicha partiya ochadi
  recipes: BOSS, orders: BOSS
};

/** Yozilgandan keyin o‘zgartirish mumkin bo‘lgan (ma'lumotnoma va holatli) to‘plamlar */
export const MUTABLE: Col[] = ['settings', 'products', 'machines', 'suppliers', 'clients', 'employees', 'batches', 'users', 'devices', 'attendance', 'audits', 'issues', 'recipes', 'orders'];

export const can = (role: Role | undefined, col: Col, kind: 'read' | 'write' = 'write') => !!role && (kind === 'read' ? READ : WRITE)[col].includes(role);
export const isBoss = (role?: Role) => role === 'egasi' || role === 'menejer';

/** Bo‘limlarga kirish huquqi (menyu uchun) */
export type Page = 'panel' | 'products' | 'supply' | 'home' | 'loads' | 'saw' | 'stock' | 'sales' | 'returns' | 'clients' | 'suppliers' | 'debts' | 'expenses' | 'staff' | 'reports' | 'journal' | 'settings' | 'audit' | 'cash';
export const PAGE_ROLES: Record<Page, Role[]> = {
  panel: BOSS,
  products: ['egasi', 'menejer', 'omborchi', 'sotuvchi'],
  supply: ['egasi', 'menejer', 'omborchi'],
  home: ALL,
  loads: ['egasi', 'menejer', 'omborchi'],
  saw: ALL,
  stock: ['egasi', 'menejer', 'omborchi', 'sotuvchi'],
  sales: ['egasi', 'menejer', 'sotuvchi'],
  returns: ['egasi', 'menejer', 'sotuvchi'],
  clients: ['egasi', 'menejer', 'sotuvchi'],
  suppliers: ['egasi', 'menejer', 'omborchi'],
  debts: ['egasi', 'menejer', 'sotuvchi'],
  expenses: ['egasi', 'menejer', 'sotuvchi'],
  staff: ['egasi', 'menejer', 'omborchi', 'arrachi'],
  reports: ['egasi', 'menejer'],
  journal: BOSS,
  settings: ALL,
  audit: BOSS,
  cash: BOSS
};
export const canPage = (role: Role | undefined, p: Page) => !!role && PAGE_ROLES[p].includes(role);
