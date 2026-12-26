/**
 * KDV beyanname hazırlığı (Modül Kitapçığı accounting, iş kuralı 8 ve "Mevzuat"): 1 No.lu beyannamenin matrah,
 * tevkifat, istisna ve indirim satırları ile 2 No.lu beyannamenin sorumlu sıfatıyla KDV satırları. Saf TypeScript.
 */
import type { Money } from '@atlas/kernel'
import { ZERO, local } from './ledger.ts'

export const VAT_SECTIONS = ['taxable', 'withheld', 'other', 'exempt', 'deduction', 'reverse_charge'] as const
export type VatSection = (typeof VAT_SECTIONS)[number]
export const ADJUSTABLE = ['other', 'deduction'] as const satisfies readonly VatSection[]

/** Kesinleşmiş belgenin KDV satırı, TL */
export interface VatDocument {
  readonly type: string
  /** "1/5" */
  readonly rate: string
  readonly base: string
  readonly vat: string
  readonly withholdingCode: string
  readonly withheld: string
  readonly exemptionCode: string
}
export interface VatAdjustment {
  readonly section: (typeof ADJUSTABLE)[number]
  readonly description: string
  readonly base: string
  readonly vat: string
}
export interface VatReturnRow {
  readonly section: VatSection
  /** Belgeden gelen satırın türü; elle eklenen satırda `manual` */
  readonly kind: 'sale' | 'purchase' | 'sale_return' | 'purchase_return' | 'reverse_charge' | 'manual'
  readonly rate: string
  /** Tevkifat ya da istisna kodu */
  readonly code: string
  readonly description: string
  readonly count: number
  readonly base: string
  /** Hesaplanan KDV; tevkifatta tevkif edilen dahil */
  readonly vat: string
  readonly withheld: string
  /** Beyannameye giren KDV */
  readonly declared: string
}
export interface VatReturnTotals {
  readonly output: string
  readonly currentDeduction: string
  readonly carriedIn: string
  readonly deduction: string
  readonly payable: string
  readonly carriedOut: string
  /** 2 No.lu beyanname */
  readonly reverseCharge: string
  /** Belgelere göre 391 ve 191 hesaplarının dönem hareketi */
  readonly expectedOutputAccount: string
  readonly expectedInputAccount: string
}

const PURCHASES = new Set(['purchase', 'freelance', 'expense_slip'])
const rateValue = (rate: string) => {
  const [n = 0, d = 1] = rate.split('/').map(Number)
  return n / (d || 1)
}

interface Bucket {
  readonly head: Pick<VatReturnRow, 'section' | 'kind' | 'rate' | 'code'>
  count: number
  base: Money
  vat: Money
  withheld: Money
  declared: Money
}

export function vatReturn(
  documents: readonly VatDocument[],
  adjustments: readonly VatAdjustment[],
  carriedIn: Money
): { rows: VatReturnRow[]; totals: VatReturnTotals } {
  const buckets = new Map<string, Bucket>()
  const put = (section: VatSection, kind: VatReturnRow['kind'], rate: string, code: string, base: Money, vat: Money, withheld: Money, declared: Money) => {
    const key = [section, kind, rate, code].join('|')
    const b = buckets.get(key) ?? { head: { section, kind, rate, code }, count: 0, base: ZERO, vat: ZERO, withheld: ZERO, declared: ZERO }
    b.count += 1
    b.base = b.base.add(base)
    b.vat = b.vat.add(vat)
    b.withheld = b.withheld.add(withheld)
    b.declared = b.declared.add(declared)
    buckets.set(key, b)
  }
  let [outputAccount, inputAccount] = [ZERO, ZERO]
  for (const d of documents) {
    const [base, vat, withheld] = [local(d.base), local(d.vat), local(d.withheld)]
    const own = vat.subtract(withheld)
    if (d.type === 'sale') {
      outputAccount = outputAccount.add(vat)
      if (vat.isZero()) put('exempt', 'sale', '', d.exemptionCode, base, ZERO, ZERO, ZERO)
      else if (d.withholdingCode) put('withheld', 'sale', d.rate, d.withholdingCode, base, vat, withheld, own)
      else put('taxable', 'sale', d.rate, '', base, vat, ZERO, vat)
    } else if (d.type === 'purchase_return') {
      inputAccount = inputAccount.subtract(vat)
      if (!vat.isZero()) put('other', 'purchase_return', d.rate, '', base, vat, withheld, own)
    } else if (d.type === 'sale_return') {
      outputAccount = outputAccount.subtract(vat)
      if (!vat.isZero()) put('deduction', 'sale_return', d.rate, '', base, vat, withheld, own)
    } else if (PURCHASES.has(d.type) && !vat.isZero()) {
      inputAccount = inputAccount.add(vat)
      if (!own.isZero()) put('deduction', 'purchase', d.rate, '', base, vat, withheld, own)
      if (!withheld.isZero()) {
        put('deduction', 'reverse_charge', '', '', base, withheld, ZERO, withheld)
        put('reverse_charge', 'purchase', d.rate, d.withholdingCode, base, vat, withheld, withheld)
      }
    }
  }
  const rows: VatReturnRow[] = [...buckets.values()].map((b) => ({
    ...b.head,
    description: '',
    count: b.count,
    base: b.base.toDecimalString(),
    vat: b.vat.toDecimalString(),
    withheld: b.withheld.toDecimalString(),
    declared: b.declared.toDecimalString(),
  }))
  for (const a of adjustments) {
    const vat = local(a.vat)
    if (a.section === 'other') outputAccount = outputAccount.add(vat)
    else inputAccount = inputAccount.add(vat)
    rows.push({ section: a.section, kind: 'manual', rate: '', code: '', description: a.description, count: 0, base: a.base, vat: a.vat, withheld: ZERO.toDecimalString(), declared: a.vat })
  }
  const order = (r: VatReturnRow) => VAT_SECTIONS.indexOf(r.section)
  rows.sort(
    (a, b) =>
      order(a) - order(b) ||
      Number(a.kind === 'manual') - Number(b.kind === 'manual') ||
      a.kind.localeCompare(b.kind) ||
      rateValue(b.rate) - rateValue(a.rate) ||
      a.code.localeCompare(b.code)
  )
  const sum = (...sections: VatSection[]) =>
    rows.filter((r) => sections.includes(r.section)).reduce((s, r) => s.add(local(r.declared)), ZERO)
  const output = sum('taxable', 'withheld', 'other')
  const current = sum('deduction')
  const deduction = current.add(carriedIn)
  const difference = output.subtract(deduction)
  return {
    rows,
    totals: {
      output: output.toDecimalString(),
      currentDeduction: current.toDecimalString(),
      carriedIn: carriedIn.toDecimalString(),
      deduction: deduction.toDecimalString(),
      payable: (difference.isNegative() ? ZERO : difference).toDecimalString(),
      carriedOut: (difference.isNegative() ? difference.negate() : ZERO).toDecimalString(),
      reverseCharge: sum('reverse_charge').toDecimalString(),
      expectedOutputAccount: outputAccount.toDecimalString(),
      expectedInputAccount: inputAccount.toDecimalString(),
    },
  }
}
