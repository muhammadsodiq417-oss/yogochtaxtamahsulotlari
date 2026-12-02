import type { GoodsUnit } from '../lib/units';
import type { Cur } from '../lib/num';

/** Har bir yozuvning umumiy maydonlari */
export interface Base {
  id: string;
  at: number;        // amal vaqti (ms)
  v: number;         // oxirgi o‘zgarish vaqti (ms)
  ct?: number;       // kiritilgan vaqti (ms)
  by: string;        // kim yozdi (user id)
  byName?: string;
  dev: string;       // qaysi qurilmadan
  del?: boolean;     // o‘chirilgan (faqat ma'lumotnomalar uchun)
  void?: boolean;    // bekor qilingan amal (hisobga kirmaydi, tarixda qoladi)
  demo?: boolean;    // sinov uchun yuklangan namuna yozuv (qayta ishga tushirishda doim o‘chadi)
  voidBy?: string; voidAt?: number; voidReason?: string;
}

export type Role = 'egasi' | 'menejer' | 'sotuvchi' | 'omborchi' | 'arrachi' | 'dasturchi';
export const ROLE_LABEL: Record<Role, string> = { egasi: 'Egasi', menejer: 'Menejer', sotuvchi: 'Sotuvchi', omborchi: 'Omborchi', arrachi: 'Arrachi', dasturchi: 'Dasturchi' };

export interface UserDoc extends Base { name: string; login: string; role: Role; active: boolean; empId?: string; machineIds?: string[] }
export interface DeviceDoc extends Base { uid: string; devId: string; name: string; ok: boolean; lastSeen?: number; okBy?: string }

export interface Settings extends Base {
  brandName: string;
  brandLogo?: string;   // data URL (kichraytirilgan)
  species: string[];
  categories?: string[];   // mahsulot kategoriyalari
  rawName?: string;
  reportTime?: string;
  resetAt?: number;        // sinov tozalangan vaqt: undan oldin yaratilgan (resetCols) yozuvlar o‘chirilgan
  resetCols?: string[];
  liveAt?: number;         // haqiqiy ish boshlangan vaqt (shundan keyin egasi qayta ishga tushira olmaydi, faqat dasturchi)
  demoAt?: number;         // namuna (sinov) ma’lumotlari yuklangan vaqt
  restarts?: number;       // necha marta qayta ishga tushirilgan
  customUnits?: CustomUnit[];  // admin qo‘lda qo‘shgan o‘lchov birliklari (bog‘, pochka…)
  expenseCats: string[];
  lockMinutes: number;
  defaultCur: Cur;
  lowStockM3?: number;
  taxBp?: number;          // aylanmadan soliq, bazis punkt (4% = 400)
  open?: { cashUZS: number; cashUSD: number; bankUZS: number; bankUSD: number; at: number };
}
export interface Rate extends Base { rate100: number; note?: string }
/** Admin qo‘lda kiritgan o‘lchov birligi: nomi va kasr xonasi (0 — faqat butun) */
export interface CustomUnit { label: string; dec: number }

/** Narx birligi. 'q' — tovar (qurilish mollari): narx o‘z birligining 1 tasi uchun (1 kg, 1 qop, 1 litr…) */
export type SellUnit = 'm3' | 'dona' | 'metr' | 'q';
export interface Product extends Base {
  name: string;
  /** wood — arradan chiqadigan yog‘och mahsuloti (o‘lchami bor); goods — sotib olib sotiladigan tovar (qurilish mollari) */
  kind?: 'wood' | 'goods';
  gunit?: GoodsUnit;                 // tovar birligi: kg, qop, litr, m²… ('boshqa' — ulabel)
  ulabel?: string;                   // qo‘lda kiritilgan birlik nomi (gunit = 'boshqa')
  udec?: number;                     // qo‘lda kiritilgan birlikning kasr xonasi
  spec?: string;                     // belgisi: o‘lchami, og‘irligi, markasi ("50 kg", "M400", "1,5×2,5 m")
  cat?: string;                      // kategoriya
  min?: number;                      // kam qolish chegarasi (asosiy miqdorda: dona yoki 1/1000 birlik)
  cost?: number;                     // tovar: odatiy kirim narxi (1 birlik, cur da)
  gram?: number;                     // 1 dona / 1 birlik og‘irligi, gramm
  t: number; w: number; l: number;   // mm (tovarda 0)
  species?: string;
  unit: SellUnit;                    // asosiy narx birligi
  price: number; cur: Cur;           // 1 birlik narxi (minor)
  sawPay?: SawPay | null;            // arrachi haqi: shu mahsulotning 1 metr (standart) / 1 dona / 1 m³ i uchun
  lotPrice?: Record<string, number>; // tannarxi boshqa eski partiyalarning sotuv narxi (partiya id → narx, cur da)
  active: boolean;
}
/** Arrachi haqi (so‘m): unit — dona, metr yoki m³; rate — 1 birlik uchun */
export interface SawPay { unit: SellUnit; rate: number }
export interface Machine extends Base { name: string; kind: string; active: boolean }
export interface Supplier extends Base { name: string; phone?: string; note?: string; active: boolean }
export interface Client extends Base { name: string; phone?: string; address?: string; note?: string; limit?: number; active: boolean }

export type PayType = 'kunbay' | 'ishbay' | 'oylik';
/** product — har mahsulotning o‘z arrachi haqi bo‘yicha (Mahsulot → Arrachi haqi) */
export type PieceBasis = 'product' | 'm3_log' | 'm3_out' | 'dona' | 'log_dona';   // log_dona — arralangan yog‘och soni (dona)
export interface Employee extends Base {
  name: string; phone?: string; position?: string;
  pay: PayType;
  rate: number;              // so‘m: kunbay — 1 kun, oylik — 1 oy, ishbay — 1 birlik
  basis?: PieceBasis;        // ishbay uchun
  active: boolean;
}

/** Yuk qabul */
/** Yuk qatori. GOST: d — diametr (sm). O‘lcham bo‘yicha: d — qator raqami, l/w/t — uzunlik/eni/qalinligi (mm).
    n — soni, vol — jami mm³. Arraga berilgan partiyada ham shu shakl (d bo‘yicha yuk qatoriga bog‘lanadi). */
export interface LoadRow { d: number; n: number; vol: number; l?: number; w?: number; t?: number }
export interface Load extends Base {
  supplierId: string;
  truck?: string; driver?: string;
  species: string;
  len: number;                 // mm (o‘lcham usulida eng uzun qator)
  method: 'gost' | 'manual' | 'size';
  rows: LoadRow[];             // gost va o‘lcham usulida
  count: number;               // xom ashyo soni (dona)
  vol: number;                 // mm³
  price: number; cur: Cur;     // 1 m³ narxi
  total: number;               // cur da
  rate100: number;
  paid: number;                // shu zahoti to‘langan (cur da)
  payMethod?: string;
  note?: string;
}

/** Arraga berilgan partiya */
export interface Batch extends Base {
  loadId: string;
  machineId: string;
  workers: string[];           // employee id
  rows: LoadRow[];             // gost usuli: qaysi diametrdan nechta
  count: number;
  vol: number;                 // mm³
  status: 'open' | 'done';
  doneAt?: number;
  note?: string;
  orderId?: string;            // qaysi buyruq bo‘yicha (bo‘lsa)
  stdId?: string;              // qaysi kesish standarti bo‘yicha arralandi (bo‘lsa)
}
/** Andoza (chiqish normasi): 1 m³ xom yog‘ochdan qaysi mahsulot qancha chiqadi. Admin qo‘lda kiritadi. */
export interface RecipeOut { productId: string; per: number; unit: SellUnit; qty: number } // per — 1 m³ xom ashyodan chiqadigan hajm (mm³); unit/qty — qanday kiritilgani
export interface Recipe extends Base { name: string; species?: string; outs: RecipeOut[]; note?: string; active: boolean }
/** Kesish standarti: 1 dona kirgan yog‘ochdan qaysi mahsulotdan nechta chiqadi.
    Admin yoki arrachi bir marta yozadi, keyin ro‘yxatdan qayta-qayta tanlanadi. l/w/t — kiradigan yog‘och o‘lchami (mm, 0 — har qanday). */
export interface StdOut { productId: string; n: number }
export interface Standard extends Base { name: string; l: number; w: number; t: number; species?: string; outs: StdOut[]; note?: string; active: boolean }
/** Arrachiga buyruq: qaysi xom yog‘ochdan qancha arralab, nima chiqarish kerak */
export interface OrderLine { productId: string; dona: number; vol: number; unit: SellUnit; qty: number } // reja: dona va hajm (mm³); unit/qty — admin qanday kiritgani
export interface Order extends Base {
  loadId: string;              // xom yog‘och (qaysi yukdan)
  raw?: string;                // buyruq paytidagi xom yog‘och turi va o‘lchami (masalan "Qarag‘ay, 6 m, 30 sm")
  inVol: number;               // arraga beriladigan xom yog‘och, mm³ (dona × 1 dona hajmi)
  inCount?: number;            // necha dona xom yog‘och (1.1.2 dan buyruq donada beriladi)
  rows?: LoadRow[];            // qaysi o‘lchamdan (yukda o‘lcham/diametr qatorlari bo‘lsa)
  stdId?: string;              // kesish standarti bo‘yicha berilgan bo‘lsa
  machineId?: string;
  workers: string[];           // arrachilar (employee id); bo‘sh — hamma arrachi
  recipeId?: string;
  lines: OrderLine[];          // nima chiqishi kerak
  status: 'open' | 'done';
  doneAt?: number;
  note?: string;
}
/** Arradan chiqqan tayyor mahsulot */
export interface Output extends Base { batchId: string; machineId: string; productId: string; dona: number; vol: number; workers: string[] }

/** dona — asosiy miqdor: yog‘ochda dona, tovarda 1/1000 birlik (lib/units.ts) */
export interface SaleItem { productId: string; dona: number; vol: number; len: number; unit: SellUnit; price: number; sum: number; lot?: string }
export interface Payment { method: PayMethod; amt: number }
export type PayMethod = 'naqd' | 'karta' | 'click' | 'payme' | 'otkazma';
export const PAY_LABEL: Record<PayMethod, string> = { naqd: 'Naqd', karta: 'Karta', click: 'Click', payme: 'Payme', otkazma: 'Bank o‘tkazma' };

export interface Sale extends Base {
  clientId: string | null;     // null — oddiy (naqd) xaridor
  clientName?: string;
  items: SaleItem[];
  cur: Cur;
  total: number;               // chegirmadan keyin
  discount: number;
  rate100: number;
  pays: Payment[];
  debt: number;                // nasiyaga qolgan (cur da)
  due?: number;                // nasiya muddati
  note?: string;
}
export interface ReturnItem { productId: string; dona: number; vol: number; price: number; sum: number; unit: SellUnit; len: number }
export interface Return extends Base {
  clientId: string | null;
  saleId?: string;
  items: ReturnItem[];
  cur: Cur;
  total: number;
  rate100: number;
  refund: number;              // naqd qaytarilgan (cur da), qolgani qarzdan ayriladi
  refundMethod?: PayMethod;
  note?: string;
}
/** Mijozdan to‘lov (nasiya uchun) */
/** Tovar kirimi: ta’minotchidan sotib olingan mahsulot. dona — asosiy miqdor, price — 1 birlik kirim narxi, sum — cur da */
export interface ReceiptItem { productId: string; dona: number; price: number; sum: number }
export interface Receipt extends Base {
  supplierId?: string;
  loadId?: string;             // yuk mashinasi bilan birga kelgan bo‘lsa (Yuk qabul)
  items: ReceiptItem[];
  cur: Cur;
  total: number;
  rate100: number;
  paid: number;                // shu zahoti to‘langan (cur da), qolgani ta’minotchiga qarz
  payMethod?: PayMethod;
  note?: string;
}
export interface ClientPay extends Base { clientId: string; cur: Cur; amt: number; method: PayMethod; rate100: number; applyCur: Cur; applyAmt: number; note?: string }
/** Ta'minotchiga to‘lov */
export interface SupplierPay extends Base { supplierId: string; cur: Cur; amt: number; method: PayMethod; rate100: number; applyCur: Cur; applyAmt: number; note?: string }
export interface Expense extends Base { cat: string; cur: Cur; amt: number; method: PayMethod; rate100: number; note?: string }
/** Davomat: kunbay hodimlar uchun */
export interface Attendance extends Base { day: string; empId: string; part: number } // 1 — to‘liq, 0.5 — yarim, 0 — kelmadi
export type SalaryKind = 'avans' | 'oylik' | 'bonus' | 'jarima';
export interface SalaryPay extends Base { empId: string; kind: SalaryKind; amt: number; method: PayMethod; note?: string }
/** Ombor tuzatish (sanoq) */
export interface Adjust extends Base { productId?: string; loadId?: string; dona?: number; vol?: number; reason: string }
export interface LogDoc extends Base { kind: string; text: string; col?: string; docId?: string; prev?: any; next?: any }

/** Kassa amali: naqd ↔ bank, egasi oldi/qo‘ydi */
export type Till = 'cash' | 'bank' | 'owner';
export interface Transfer extends Base { from: Till; to: Till; cur: Cur; amt: number; note?: string }
/** Kassani sanash: hisob bo‘yicha va haqiqatda */
export interface CashCount extends Base { till: 'cash' | 'bank'; cur: Cur; expected: number; counted: number; diff: number; note?: string }
/** Audit natijasi (kun bo‘yicha) */
export interface AuditRun extends Base { day: string; status: 'ok' | 'warn' | 'critical'; checks: number; found: number; totals: Record<string, number>; closing: Record<string, number>; manual?: boolean }
/** Nomuvofiqlik */
export type Severity = 'critical' | 'warn';
export interface Issue extends Base { code: string; severity: Severity; title: string; text: string; diff?: string; refs: string[]; day?: string; status: 'open' | 'resolved'; seenAt: number; gone?: boolean; resolvedBy?: string; resolvedByName?: string; resolvedAt?: number; resolveNote?: string }

export interface DB {
  settings: Settings[];
  rates: Rate[];
  products: Product[];
  machines: Machine[];
  suppliers: Supplier[];
  clients: Client[];
  employees: Employee[];
  loads: Load[];
  batches: Batch[];
  outputs: Output[];
  sales: Sale[];
  returns: Return[];
  receipts: Receipt[];
  clientPays: ClientPay[];
  supplierPays: SupplierPay[];
  expenses: Expense[];
  attendance: Attendance[];
  salaryPays: SalaryPay[];
  adjusts: Adjust[];
  log: LogDoc[];
  users: UserDoc[];
  devices: DeviceDoc[];
  transfers: Transfer[];
  cashCounts: CashCount[];
  audits: AuditRun[];
  issues: Issue[];
  recipes: Recipe[];
  orders: Order[];
  standards: Standard[];
}
export type Col = keyof DB;
export const COLS: Col[] = ['settings', 'rates', 'products', 'machines', 'suppliers', 'clients', 'employees', 'loads', 'batches', 'outputs', 'sales', 'returns', 'receipts', 'clientPays', 'supplierPays', 'expenses', 'attendance', 'salaryPays', 'adjusts', 'log', 'users', 'devices', 'transfers', 'cashCounts', 'audits', 'issues', 'recipes', 'orders', 'standards'];
