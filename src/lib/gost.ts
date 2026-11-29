/* GOST 2708-75 "Lesomaterialy kruglye. Tablicy ob'emov" — yumaloq yog‘och hajmi jadvali.
   Hajm yuqori kesik diametri (po‘stloqsiz, sm) va nominal uzunlik (m) bo‘yicha.
   Manba: GOST 2708-75, 1-jadval (3,0–6,5 m ustunlari). 56 sm × 5,5 m katakchasidagi
   bosma xato (1,12) qo‘shni qiymatlar bo‘yicha 1,62 ga tuzatilgan. */
import { parseDec } from './num';

export const GOST_DIAMETERS = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80];

const RAW: Record<string, string> = {
  '3000': '.0170 .0210 .026 .032 .038 .045 .052 .069 .086 .107 .130 .157 .185 .220 .25 .28 .32 .36 .39 .43 .47 .52 .57 .62 .67 .73 .80 .86 .92 .99 1.06 1.13 1.20 1.27 1.34 1.41 1.49 1.57 1.66 1.74',
  '3500': '.0210 .0260 .031 .037 .046 .053 .061 .082 .103 .126 .154 .184 .210 .250 .28 .33 .37 .42 .46 .50 .56 .61 .67 .73 .79 .86 .93 1.01 1.08 1.16 1.24 1.33 1.40 1.49 1.57 1.66 1.75 1.85 1.95 2.05',
  '4000': '.0260 .0320 .037 .045 .053 .062 .073 .095 .120 .147 .178 .210 .250 .290 .33 .38 .43 .48 .53 .58 .64 .70 .77 .84 .91 .99 1.07 1.16 1.25 1.33 1.43 1.52 1.61 1.70 1.80 1.90 2.01 2.12 2.24 2.35',
  '4500': '.0310 .0370 .044 .053 .063 .074 .084 .110 .138 .170 .200 .240 .280 .330 .38 .43 .49 .54 .60 .66 .73 .80 .87 .95 1.03 1.12 1.21 1.31 1.41 1.51 1.62 1.72 1.82 1.92 2.02 2.14 2.26 2.39 2.52 2.66',
  '5000': '.0350 .0430 .051 .062 .073 .085 .097 .124 .156 .190 .230 .270 .320 .370 .42 .48 .54 .60 .67 .74 .81 .89 .98 1.06 1.15 1.25 1.35 1.46 1.57 1.68 1.80 1.91 2.02 2.13 2.25 2.38 2.52 2.67 2.82 2.97',
  '5500': '.040 .049 .058 .070 .083 .097 .110 .140 .175 .210 .250 .300 .350 .410 .47 .53 .60 .67 .74 .82 .90 .99 1.08 1.18 1.28 1.39 1.50 1.62 1.74 1.86 1.99 2.11 2.23 2.35 2.48 2.62 2.77 2.92 3.08 3.24',
  '6000': '.045 .055 .065 .080 .093 .108 .123 .155 .194 .23 .28 .33 .39 .45 .52 .59 .66 .74 .82 .90 1.00 1.09 1.19 1.30 1.41 1.53 1.65 1.78 1.91 2.05 2.18 2.32 2.44 2.57 2.72 2.87 3.03 3.20 3.38 3.57',
  '6500': '.051 .061 .075 .090 .103 .120 .135 .172 .210 .26 .31 .36 .43 .49 .56 .64 .72 .80 .90 .99 1.08 1.20 1.30 1.41 1.54 1.67 1.80 1.95 2.08 2.23 2.37 2.52 2.66 2.81 2.97 3.14 3.32 3.51 3.70 3.90'
};

export const GOST_LENGTHS = Object.keys(RAW).map(Number); // mm

const TABLE: Record<number, Record<number, number>> = {};
for (const [len, row] of Object.entries(RAW)) {
  const vals = row.trim().split(/\s+/);
  const m: Record<number, number> = {};
  GOST_DIAMETERS.forEach((d, i) => { m[d] = parseDec(vals[i], 9) as number; });
  TABLE[Number(len)] = m;
}

/** Bitta g‘o‘la hajmi, mm³. Jadvalda bo‘lmasa null. */
export function gostVolume(diameterCm: number, lengthMm: number): number | null {
  const row = TABLE[lengthMm];
  if (!row) return null;
  const v = row[diameterCm];
  return typeof v === 'number' && v > 0 ? v : null;
}

/** Jadvaldagi eng yaqin diametr (toq diametrlar 16 sm dan yuqorida jadvalda yo‘q: GOST bo‘yicha juftga yaxlitlanadi) */
export function gostDiameter(d: number): number | null {
  if (!Number.isFinite(d) || d < 8 || d > 81) return null;
  const r = Math.round(d);
  if (r <= 14) return r;
  // GOST 2292: 14 sm dan yuqori diametrlar 2 sm gradatsiyada, 1 sm qoldiq yuqoriga emas pastga tashlanadi
  return r % 2 === 0 ? r : r - 1;
}

export const gostRowCheck = () => Object.values(RAW).every((r) => r.trim().split(/\s+/).length === GOST_DIAMETERS.length);
