/**
 * Bilanço ve gelir tablosu (1 Sıra No.lu MSUGT biçimi). Bakiyeler borç eksi alacaktır. Yıl içinde henüz
 * yansıtılmamış 7. sınıf giderler fonksiyonunun hesabında gösterilir; kapanış fişi de aynı eşlemeyi kullanır.
 * Saf TypeScript: I/O yok.
 */
import { __, translated } from '@atlas/kernel'
import type { Money } from '@atlas/kernel'
import { ZERO, mainCodeOf } from './ledger.ts'

/** Üretim giderlerinin toplandığı stok hesabı */
export const WORK_IN_PROGRESS = '151'
export const NET_PROFIT = '590'
export const NET_LOSS = '591'
export const TAX_EXPENSE = '691'

const TARGET_7A: Record<string, string> = { 74: '622', 75: '630', 76: '631', 77: '632', 78: '660' }
const TARGET_CENTER: Record<string, string> = { production: WORK_IN_PROGRESS, service: '622', sales: '631', admin: '632' }

/**
 * 7. sınıf hesabın yansıtıldığı hesap. 7/A'da hesabın grubu, 7/B'de masraf merkezinin türü belirler; üretim
 * giderleri (710–730; 7/B'de üretim merkezleri) stoka gider.
 */
export function costTarget(code: string, centerType = ''): string {
  if (!code.startsWith('79')) return TARGET_7A[code.slice(0, 2)] ?? WORK_IN_PROGRESS
  if (mainCodeOf(code) === '797') return '660'
  // Üretime çıkan malzemede 790 ve 799 birbirini götürür; kalan 790, bakımda kullanılan parça gibi giderdir.
  return TARGET_CENTER[centerType] ?? '632'
}

export interface StatementBalance {
  readonly code: string
  readonly centerType?: string
  readonly balance: Money
}
/** Ana hesap → bakiye; 7. sınıf hedef hesabına taşınmış */
export interface StatementAmounts {
  readonly accounts: ReadonlyMap<string, Money>
  /** Yansıtılmamış 7. sınıf giderlerin toplamı */
  readonly unreflected: Money
}

export function statementAmounts(balances: Iterable<StatementBalance>): StatementAmounts {
  const accounts = new Map<string, Money>()
  let unreflected = ZERO
  for (const { code, centerType, balance } of balances) {
    const isCost = code.startsWith('7')
    const key = isCost ? costTarget(code, centerType) : mainCodeOf(code)
    if (isCost) unreflected = unreflected.add(balance)
    accounts.set(key, (accounts.get(key) ?? ZERO).add(balance))
  }
  return { accounts, unreflected }
}

export type StatementRowKind = 'section' | 'group' | 'account' | 'subtotal' | 'total'
export interface StatementRow {
  readonly kind: StatementRowKind
  /** Hesap, grup ya da sınıf kodu; ara toplamda boş */
  readonly code: string
  readonly label: string
  /** Her sütunun tutarı; düzenleyici hesap, gider ve zarar eksidir */
  readonly amounts: readonly Money[]
}

const sum = (amounts: StatementAmounts, test: (code: string) => boolean) =>
  [...amounts.accounts].reduce((total, [code, m]) => (test(code) ? total.add(m) : total), ZERO)
const codesOf = (columns: readonly StatementAmounts[], prefix: string) =>
  [...new Set(columns.flatMap((c) => [...c.accounts.keys()]))]
    .filter((code) => code.startsWith(prefix) && columns.some((c) => !(c.accounts.get(code) ?? ZERO).isZero()))
    .sort()

const INCOME_LINES: ReadonlyArray<readonly [prefix: string, label: string, subtotal?: string]> = translated([
  ['60', 'Brüt satışlar'],
  ['61', 'Satış indirimleri (-)', 'Net satışlar'],
  ['62', 'Satışların maliyeti (-)', 'Brüt satış kârı veya zararı'],
  ['63', 'Faaliyet giderleri (-)', 'Faaliyet kârı veya zararı'],
  ['64', 'Diğer faaliyetlerden olağan gelir ve kârlar'],
  ['65', 'Diğer faaliyetlerden olağan gider ve zararlar (-)'],
  ['66', 'Finansman giderleri (-)', 'Olağan kâr veya zarar'],
  ['67', 'Olağandışı gelir ve kârlar'],
  ['68', 'Olağandışı gider ve zararlar (-)', 'Dönem kârı veya zararı'],
  [TAX_EXPENSE, 'Dönem kârı vergi ve diğer yasal yükümlülük karşılıkları (-)', 'Dönem net kârı veya zararı'],
])

/** Gelir artı, gider eksi; ara toplamlar yürüyen toplamdır. */
export function incomeRows(columns: readonly StatementAmounts[], nameOf: (code: string) => string): StatementRow[] {
  const rows: StatementRow[] = []
  let running = columns.map(() => ZERO)
  for (const [prefix, label, subtotal] of INCOME_LINES) {
    const amounts = columns.map((c) => sum(c, (code) => code.startsWith(prefix)).negate())
    running = running.map((r, i) => r.add(amounts[i]!))
    rows.push({ kind: 'group', code: prefix, label, amounts })
    if (prefix !== TAX_EXPENSE)
      for (const code of codesOf(columns, prefix))
        rows.push({
          kind: 'account',
          code,
          label: nameOf(code),
          amounts: columns.map((c) => (c.accounts.get(code) ?? ZERO).negate()),
        })
    if (subtotal)
      rows.push({ kind: prefix === TAX_EXPENSE ? 'total' : 'subtotal', code: '', label: subtotal, amounts: running })
  }
  return rows
}
/** Vergi öncesi (`beforeTax`) ya da net sonuç; kâr artı. Yalnızca gelir tablosu satırlarını toplar. */
export const incomeResult = (c: StatementAmounts, beforeTax = false) =>
  sum(c, (code) => INCOME_LINES.some(([p]) => code.startsWith(p) && !(beforeTax && p === TAX_EXPENSE))).negate()

/** Kapanmamış 6. sınıf bakiyesini dönem net kârına (590) ya da zararına (591) taşır. */
function withResult({ accounts, unreflected }: StatementAmounts): StatementAmounts {
  const result = sum({ accounts, unreflected }, (code) => code.startsWith('6'))
  const out = new Map([...accounts].filter(([code]) => /^[1-5]/.test(code)))
  if (!result.isZero()) {
    const code = result.isNegative() ? NET_PROFIT : NET_LOSS
    out.set(code, (out.get(code) ?? ZERO).add(result))
  }
  return { accounts: out, unreflected }
}

export interface BalanceSheetSides {
  readonly assets: StatementRow[]
  readonly liabilities: StatementRow[]
}
export function balanceSheetRows(columns: readonly StatementAmounts[], nameOf: (code: string) => string): BalanceSheetSides {
  const shown = columns.map(withResult)
  const side = (classes: readonly string[], sign: 1 | -1, title: string): StatementRow[] => {
    const signed = (m: Money) => (sign === 1 ? m : m.negate())
    const amounts = (test: (code: string) => boolean) => shown.map((c) => signed(sum(c, test)))
    const rows: StatementRow[] = []
    for (const cls of classes) {
      const codes = codesOf(shown, cls)
      rows.push({ kind: 'section', code: cls, label: nameOf(cls), amounts: amounts((c) => c.startsWith(cls)) })
      for (const group of [...new Set(codes.map((c) => c.slice(0, 2)))]) {
        rows.push({ kind: 'group', code: group, label: nameOf(group), amounts: amounts((c) => c.startsWith(group)) })
        for (const code of codes.filter((c) => c.startsWith(group)))
          rows.push({ kind: 'account', code, label: nameOf(code), amounts: amounts((c) => c === code) })
      }
    }
    rows.push({ kind: 'total', code: '', label: title, amounts: amounts((c) => classes.includes(c[0]!)) })
    return rows
  }
  return { assets: side(['1', '2'], 1, __('Aktif toplamı')), liabilities: side(['3', '4', '5'], -1, __('Pasif toplamı')) }
}

/** Bir yıl öncesinin aynı günü; 29 Şubat 28'e iner. */
export const yearBefore = (date: string) =>
  `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`.replace(/-02-29$/, '-02-28')
