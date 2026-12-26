/**
 * Yıl sonu kapanışı (iş kuralı 9, kabul 7; ADR-0038): yılın bakiyelerinden kapanış, açılış ve sonuç devri
 * fişlerini kurar. Saf TypeScript: I/O yok.
 */
import { Money, currencyExponent, divideRounded } from '@atlas/kernel'
import { LOCAL_CURRENCY } from './entry.ts'
import { ZERO, mainCodeOf, sides } from './ledger.ts'
import { NET_LOSS, NET_PROFIT, TAX_EXPENSE, costTarget } from './statements.ts'

/** Fişin kaynak türü. Raporlar hangi fişi dışarıda bırakacağını buradan bilir. */
export const YEAR_END_STEPS = ['cost', 'tax', 'result', 'closing', 'opening', 'transfer'] as const
export type YearEndStep = (typeof YEAR_END_STEPS)[number]
export const yearEndSource = (step: YearEndStep) => `year_${step}`
/** Kapanan yılın 31 Aralık fişleri; kalan ikisi yeni yılın 1 Ocak fişleridir. */
export const CLOSING_STEPS: readonly YearEndStep[] = ['cost', 'tax', 'result', 'closing']

/** Bakiyenin izlendiği kırılım: açılış fişi cariyi, kasayı, bankayı ve dövizi korur. */
export interface Dimensions {
  readonly accountId: string
  readonly code: string
  readonly currency: string
  readonly partnerId: string | null
  readonly partnerCode: string
  readonly partnerName: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly costCenterId: string | null
  readonly centerType: string
}
/** Tutarlar borç eksi alacak */
export interface Posting extends Dimensions {
  readonly local: Money
  readonly amount: Money
}
export interface YearEndLine extends Dimensions {
  readonly debit: Money
  readonly credit: Money
  readonly amountCurrency: Money
  readonly rate: string
}

const keyOf = (d: Dimensions) =>
  [d.code, d.currency, d.partnerId, d.cashboxId, d.bankAccountId, d.costCenterId].map((x) => x ?? '').join('|')

/** Dövizi yerel tutarla aynı yönde değilse (kur farkı kalıntısı) satır yerel parayla yazılır. */
function lineOf(p: Posting): YearEndLine {
  const { local, amount, ...dimensions } = p
  const abs = (m: Money) => (m.isNegative() ? m.negate() : m)
  const foreign = p.currency !== LOCAL_CURRENCY && !amount.isZero() && amount.isNegative() === local.isNegative()
  const rate = foreign
    ? divideRounded(
        BigInt(abs(local).amount) * 10n ** BigInt(6 + currencyExponent(p.currency)),
        BigInt(abs(amount).amount) * 10n ** BigInt(currencyExponent(LOCAL_CURRENCY)),
        'half-up'
      )
    : 1_000_000n
  const digits = String(rate).padStart(7, '0')
  return {
    ...dimensions,
    ...sides(local),
    currency: foreign ? p.currency : LOCAL_CURRENCY,
    amountCurrency: foreign ? abs(amount) : abs(local),
    rate: `${digits.slice(0, -6)}.${digits.slice(-6)}`.replace(/\.?0+$/, ''),
  }
}

const debits = (list: readonly Posting[]) => list.filter((p) => !p.local.isNegative())
const credits = (list: readonly Posting[]) => list.filter((p) => p.local.isNegative())
/** Kapanan alacak bakiyesi borca yazılır; fişte önce borçlar durur. */
const creditsFirst = (list: readonly Posting[]) => [...credits(list), ...debits(list)]

class Balances {
  private readonly slots = new Map<string, Posting>()
  constructor(postings: Iterable<Posting>) {
    for (const p of postings) this.add(p)
  }
  add(p: Posting): void {
    const key = keyOf(p)
    const s = this.slots.get(key)
    this.slots.set(key, s ? { ...s, local: s.local.add(p.local), amount: s.amount.add(p.amount) } : p)
  }
  open(test: (code: string) => boolean): Posting[] {
    return [...this.slots.values()]
      .filter((s) => test(s.code) && !s.local.isZero())
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.partnerName.localeCompare(b.partnerName, 'tr')))
  }
  total(test: (code: string) => boolean): Money {
    return this.open(test).reduce((t, s) => t.add(s.local), ZERO)
  }
}

export interface YearEndInput {
  readonly postings: Iterable<Posting>
  /** Kayıt alabilen hesabı bulur; yoksa `undefined` */
  readonly account: (code: string) => { readonly id: string; readonly code: string } | undefined
  /** Ayrılacak vergi karşılığı (691 / 370) */
  readonly tax: Money
}
export interface YearEndPlan {
  readonly entries: ReadonlyArray<{ readonly step: YearEndStep; readonly lines: readonly YearEndLine[] }>
  /** Kayıt alabilen hesabı bulunamayan ana hesaplar */
  readonly missing: readonly string[]
  readonly profitBeforeTax: Money
  readonly netProfit: Money
}

export function planYearEnd({ postings, account, tax }: YearEndInput): YearEndPlan {
  const book = new Balances(postings)
  const missing = new Set<string>()
  const entries: Array<{ step: YearEndStep; lines: YearEndLine[] }> = []
  let current: Posting[] = []

  const post = (p: Posting) => {
    if (p.local.isZero()) return
    book.add(p)
    current.push(p)
  }
  /** Kırılımsız satır: yalnızca hesap ve yerel tutar */
  const to = (code: string, local: Money) => {
    if (local.isZero()) return
    const a = account(code)
    if (!a) missing.add(code)
    post({
      accountId: a?.id ?? '',
      code: a?.code ?? code,
      currency: LOCAL_CURRENCY,
      partnerId: null,
      partnerCode: '',
      partnerName: '',
      cashboxId: null,
      bankAccountId: null,
      costCenterId: null,
      centerType: '',
      local,
      amount: local,
    })
  }
  const close = (s: Posting) => post({ ...s, local: s.local.negate(), amount: s.amount.negate() })
  const finish = (step: YearEndStep) => {
    if (current.length) entries.push({ step, lines: current.map(lineOf) })
    current = []
  }
  const under = (...roots: string[]) => (code: string) => roots.includes(mainCodeOf(code))

  // 1. Giderler yansıtma hesabıyla gelir tablosuna ve stoka aktarılır, sonra 7. sınıf kapatılır.
  const costs = book.open((c) => c.startsWith('7'))
  const reflect = new Map<string, Money>()
  for (const s of costs) {
    const key = `${s.code.startsWith('79') ? '798' : `${s.code.slice(0, 2)}1`}>${costTarget(s.code, s.centerType)}`
    reflect.set(key, (reflect.get(key) ?? ZERO).add(s.local))
  }
  for (const [key, amount] of [...reflect].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [reflection, target] = key.split('>') as [string, string]
    to(target, amount)
    to(reflection, amount.negate())
  }
  for (const s of creditsFirst(book.open((c) => c.startsWith('7')))) close(s)
  finish('cost')

  const profitBeforeTax = book.total((c) => c.startsWith('6') && !under(TAX_EXPENSE)(c)).negate()

  // 2. Vergi karşılığı; yıl içinde peşin ödenen vergi karşılıktan düşülmek üzere 371'e alınır.
  if (!tax.isZero()) {
    to(TAX_EXPENSE, tax)
    to('370', tax.negate())
    let left = tax
    for (const s of book.open(under('193'))) {
      if (left.isZero() || s.local.isNegative()) continue
      const used = s.local.compare(left) < 0 ? s.local : left
      to('371', used)
      post({ ...s, currency: LOCAL_CURRENCY, local: used.negate(), amount: used.negate() })
      left = left.subtract(used)
    }
  }
  finish('tax')

  // 3. Gelir ve giderler 690'a, sonuç 692 üzerinden dönem net kârına ya da zararına.
  const results = book.open((c) => c.startsWith('6') && !under('690', '692')(c))
  for (const group of [credits(results), debits(results)]) {
    const total = group.reduce((t, s) => t.add(s.local), ZERO)
    if (!total.isNegative()) to('690', total)
    for (const s of group) close(s)
    if (total.isNegative()) to('690', total)
  }
  const move = (from: string, target: (balance: Money) => string) => {
    const open = book.open(under(from))
    const balance = open.reduce((t, s) => t.add(s.local), ZERO)
    if (balance.isNegative()) for (const s of open) close(s)
    to(target(balance), balance)
    if (!balance.isNegative()) for (const s of open) close(s)
    return balance
  }
  move('690', () => '692')
  const netProfit = move('692', (b) => (b.isNegative() ? NET_PROFIT : NET_LOSS)).negate()
  finish('result')

  // 4 ve 5. Bilanço (ve nazım) hesapları kapanır, aynı bakiyelerle yeni yılda açılır.
  const open = book.open(() => true)
  for (const s of creditsFirst(open)) close(s)
  finish('closing')
  for (const s of [...debits(open), ...credits(open)]) post(s)
  finish('opening')

  // 6. Geçen yılın sonucu yeni yılın sonucuyla karışmasın.
  move(NET_PROFIT, () => '570')
  move(NET_LOSS, () => '580')
  finish('transfer')

  return { entries, missing: [...missing].sort(), profitBeforeTax, netProfit }
}

/** "25" ya da "12,5" yüzde oranıyla önerilen karşılık; zararda ve oran boşsa sıfır. */
export function suggestedTax(profit: Money, rate: string): Money {
  if (!rate || profit.isNegative()) return ZERO
  const [whole = '0', fraction = ''] = rate.split('.')
  const hundredths = BigInt(whole + fraction.padEnd(2, '0').slice(0, 2))
  return Money.of(Number(divideRounded(BigInt(profit.amount) * hundredths, 10_000n, 'half-up')), LOCAL_CURRENCY)
}
