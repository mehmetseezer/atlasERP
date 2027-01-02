/**
 * Beyanname ve e-Defter günleri (ADR-0082). Günler kanundaki son gündür; hafta sonuna ya da tatile gelen gün izleyen
 * ilk iş gününe kayar. Duyuruyla uzatılan gün kayda elle yazılır. Saf TypeScript: I/O yok.
 */
export const TAX_KINDS = ['vat1', 'vat2', 'withholding', 'provisional', 'annual', 'e_ledger'] as const
export type TaxKind = (typeof TAX_KINDS)[number]
export const TAXPAYER_TYPES = ['corporate', 'income'] as const
export type TaxpayerType = (typeof TAXPAYER_TYPES)[number]
export const WITHHOLDING_FREQUENCIES = ['monthly', 'quarterly'] as const
export type WithholdingFrequency = (typeof WITHHOLDING_FREQUENCIES)[number]
export const E_LEDGER_MODES = ['none', 'monthly', 'quarterly'] as const
export type ELedgerMode = (typeof E_LEDGER_MODES)[number]

export interface TaxProfile {
  readonly taxpayer: TaxpayerType
  readonly withholding: WithholdingFrequency
  readonly eLedger: ELedgerMode
}
export interface TaxSlot {
  readonly kind: TaxKind
  /** "2026-12", "2026-Q4" ya da "2026" */
  readonly period: string
  readonly from: string
  readonly to: string
  /** Kanundaki son gün */
  readonly due: string
}

const pad = (n: number) => String(n).padStart(2, '0')
/** Yılın `month`. ayı 12'yi aşarsa izleyen yıla geçer. */
const on = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10)
const lastDay = (year: number, month: number) => on(year, month + 1, 0)

/** Dönemi verilen yılda olan beyannameler, son gün sırasıyla */
export function taxSlots(profile: TaxProfile, year: number): TaxSlot[] {
  const slots: TaxSlot[] = []
  const month = (kind: TaxKind, m: number, due: string) => slots.push({ kind, period: `${year}-${pad(m)}`, from: on(year, m, 1), to: lastDay(year, m), due })
  const quarter = (kind: TaxKind, q: number, due: string) => slots.push({ kind, period: `${year}-Q${q}`, from: on(year, q * 3 - 2, 1), to: lastDay(year, q * 3), due })
  const corporate = profile.taxpayer === 'corporate'
  const ledgerDay = corporate ? 14 : 10
  // Aralık berati hesap dönemi beyannamesinin verildiği ayı izleyen aya kadar yüklenir.
  const ledgerYearEnd = on(year + 1, corporate ? 5 : 4, ledgerDay)
  for (let m = 1; m <= 12; m++) {
    month('vat1', m, on(year, m + 1, 28))
    month('vat2', m, on(year, m + 1, 25))
    if (profile.withholding === 'monthly') month('withholding', m, on(year, m + 1, 26))
    if (profile.eLedger === 'monthly') month('e_ledger', m, m === 12 ? ledgerYearEnd : on(year, m + 4, ledgerDay))
  }
  for (let q = 1; q <= 4; q++) {
    if (profile.withholding === 'quarterly') quarter('withholding', q, on(year, q * 3 + 1, 26))
    quarter('provisional', q, on(year, q * 3 + 2, 17))
    if (profile.eLedger === 'quarterly') quarter('e_ledger', q, q === 4 ? ledgerYearEnd : on(year, q * 3 + 3, ledgerDay))
  }
  slots.push({ kind: 'annual', period: String(year), from: on(year, 1, 1), to: on(year, 12, 31), due: corporate ? on(year + 1, 4, 30) : on(year + 1, 3, 31) })
  return slots.sort((a, b) => (a.due === b.due ? TAX_KINDS.indexOf(a.kind) - TAX_KINDS.indexOf(b.kind) : a.due < b.due ? -1 : 1))
}

const FIXED_HOLIDAYS = new Set(['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29'])
/** `work`: gün → iş gününün yüzdesi; dini bayramlar buradan gelir, yoksa yalnızca sabit tatiller bilinir. */
export function dueOn(legal: string, work: ReadonlyMap<string, number> = new Map()): string {
  const at = new Date(`${legal}T00:00:00Z`)
  for (;;) {
    const date = at.toISOString().slice(0, 10)
    const weekend = at.getUTCDay() === 0 || at.getUTCDay() === 6
    if (!weekend && !FIXED_HOLIDAYS.has(date.slice(5)) && work.get(date) !== 0) return date
    at.setUTCDate(at.getUTCDate() + 1)
  }
}

export const taxFilingId = (s: Pick<TaxSlot, 'kind' | 'period'>) => `${s.kind}-${s.period}`
/** "vat1-2026-12" → kind ve dönem; biçim tanınmıyorsa undefined */
export function parseTaxFilingId(id: string): { kind: TaxKind; period: string; year: number } | undefined {
  const m = /^([a-z0-9_]+)-((20\d{2})(?:-(?:0[1-9]|1[0-2]|Q[1-4]))?)$/.exec(id)
  return m && (TAX_KINDS as readonly string[]).includes(m[1]!) ? { kind: m[1] as TaxKind, period: m[2]!, year: Number(m[3]) } : undefined
}

/** `none`: verilecek bir şey yok (sorumlu sıfatıyla KDV doğmamış ay) */
export type TaxState = 'filed' | 'none' | 'late' | 'due' | 'upcoming'
export function taxState(s: { readonly filedOn: string; readonly to: string; readonly due: string; readonly empty: boolean }, today: string): TaxState {
  if (s.filedOn) return 'filed'
  if (today <= s.to) return 'upcoming'
  if (s.empty) return 'none'
  return s.due < today ? 'late' : 'due'
}
