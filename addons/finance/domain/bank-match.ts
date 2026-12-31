/**
 * Ekstre satırına karşılık önerme (Modül Kitapçığı finance, iş kuralı 12). Sıra: referans, tutar ve karşı
 * IBAN, kural tablosu, tutar ve tarih yakınlığı. Sonuç yalnızca öneridir; kayıt kullanıcı onayıyla açılır.
 * Saf TypeScript: I/O yok.
 */
import { Money } from '@atlas/kernel'

const fold = (text: string) => text.toLocaleLowerCase('tr').replace(/ı/g, 'i')

export type RuleField = 'description' | 'name' | 'reference' | 'iban'
export type RuleAction = 'partner' | 'entry' | 'ignore'
export type SuggestedBy = 'reference' | 'iban' | 'rule' | 'amount'

export interface MatchLine {
  readonly date: string
  /** İşaretli tutar */
  readonly amount: Money
  readonly description: string
  readonly iban: string
  readonly name: string
  readonly reference: string
}
/** Defterdeki, başka satırla eşleşmemiş hesap hareketi */
export interface MatchMove {
  readonly id: string
  readonly date: string
  readonly amount: Money
  readonly docNo: string
  readonly partnerId: string
}
/** Hesabın para biriminde açık fatura */
export interface MatchInvoice {
  readonly id: string
  readonly partnerId: string
  readonly number: string
  readonly dueDate: string
  readonly side: 'in' | 'out'
  readonly residual: Money
}
export interface MatchRule {
  readonly id: string
  readonly field: RuleField
  readonly pattern: string
  readonly direction: 'any' | 'in' | 'out'
  readonly action: RuleAction
  readonly partnerId: string
  readonly purpose?: string
}
export interface MatchContext {
  readonly moves: readonly MatchMove[]
  readonly invoices: readonly MatchInvoice[]
  /** Öncelik sırasında */
  readonly rules: readonly MatchRule[]
  /** IBAN → cari; aynı IBAN birden çok cariyse haritada yoktur */
  readonly partnerByIban: ReadonlyMap<string, string>
  /** Şirketin kendi hesapları: IBAN → banka hesabı */
  readonly ownAccounts: ReadonlyMap<string, string>
  readonly toleranceDays: number
  readonly toleranceAmount: Money
}

export type Suggestion = { readonly by: SuggestedBy } & (
  | { readonly kind: 'move'; readonly moveId: string }
  | { readonly kind: 'payment'; readonly partnerId: string; readonly invoiceId: string | null }
  | { readonly kind: 'transfer'; readonly accountId: string }
  | { readonly kind: 'entry'; readonly purpose?: string }
  | { readonly kind: 'ignore' }
)

const DAY = 86_400_000
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY
const abs = (m: Money) => (m.isNegative() ? m.negate() : m)

/** Belge numarası metinde ayrı bir sözcük olarak geçiyor mu; "SF-2026-000012", "SF 2026 000012" ve "SF2026000012" aynıdır. */
export function mentions(text: string, number: string): boolean {
  const parts = number.toUpperCase().match(/[A-Z]+|\d+/g)
  if (!parts || number.replace(/\W/g, '').length < 5) return false
  return new RegExp(`(?<![A-Z0-9])${parts.join('[\\W_]*')}(?![A-Z0-9])`).test(text.toUpperCase())
}

const textOf = (line: MatchLine, field: RuleField) => fold(line[field])
export const ruleApplies = (rule: MatchRule, line: MatchLine) =>
  (rule.direction === 'any' || rule.direction === (line.amount.isNegative() ? 'out' : 'in')) &&
  textOf(line, rule.field).includes(fold(rule.pattern))

export function suggest(line: MatchLine, c: MatchContext): Suggestion | undefined {
  const side = line.amount.isNegative() ? 'out' : 'in'
  const amount = abs(line.amount)
  const text = `${line.reference} ${line.description}`
  const moves = c.moves
    .filter((m) => m.amount.compare(line.amount) === 0)
    .sort((a, b) => days(a.date, line.date) - days(b.date, line.date))
  const near = moves.filter((m) => days(m.date, line.date) <= c.toleranceDays)
  const invoices = c.invoices.filter((i) => i.side === side)
  /** Para zaten elle girilmişse ikinci kez kaydedilmez: aynı carinin aynı tutarlı yakın hareketi önce gelir. */
  const pay = (by: SuggestedBy, partnerId: string, invoiceId: string | null): Suggestion => {
    const entered = near.find((m) => m.partnerId === partnerId)
    return entered ? { kind: 'move', moveId: entered.id, by } : { kind: 'payment', partnerId, invoiceId, by }
  }

  const byNo = moves.find((m) => mentions(text, m.docNo))
  if (byNo) return { kind: 'move', moveId: byNo.id, by: 'reference' }
  const named = invoices.filter((i) => mentions(text, i.number))
  if (named.length && new Set(named.map((i) => i.partnerId)).size === 1) {
    const only = named.length === 1 && amount.compare(named[0]!.residual) <= 0
    return pay('reference', named[0]!.partnerId, only ? named[0]!.id : null)
  }

  const own = line.iban && c.ownAccounts.get(line.iban)
  if (own) {
    const entered = near.find((m) => !m.partnerId)
    return entered ? { kind: 'move', moveId: entered.id, by: 'iban' } : { kind: 'transfer', accountId: own, by: 'iban' }
  }
  const partnerId = line.iban && c.partnerByIban.get(line.iban)
  if (partnerId) {
    const exact = invoices.filter((i) => i.partnerId === partnerId && i.residual.compare(amount) === 0)
    return pay('iban', partnerId, exact.length === 1 ? exact[0]!.id : null)
  }

  const rule = c.rules.find((r) => ruleApplies(r, line))
  if (rule?.action === 'partner') return pay('rule', rule.partnerId, null)
  if (rule) {
    const entered = rule.action === 'entry' ? near.find((m) => !m.partnerId) : undefined
    return entered ? { kind: 'move', moveId: entered.id, by: 'rule' }  : rule.action === 'entry' ? { kind: 'entry', by: 'rule', ...(rule.purpose ? { purpose: rule.purpose } : {}) } : { kind: 'ignore', by: 'rule' }
  }

  if (near[0]) return { kind: 'move', moveId: near[0].id, by: 'amount' }
  const close = invoices.filter(
    (i) => abs(i.residual.subtract(amount)).compare(c.toleranceAmount) <= 0 && days(i.dueDate, line.date) <= c.toleranceDays
  )
  // Birden çok aday varsa tahmin yapılmaz.
  if (close.length !== 1) return undefined
  const [invoice] = close
  return { kind: 'payment', partnerId: invoice!.partnerId, invoiceId: amount.compare(invoice!.residual) <= 0 ? invoice!.id : null, by: 'amount' }
}

/** Satırları sırayla önerir; bir hareket yalnızca bir satıra, bir fatura en çok açık tutarı kadar önerilir. */
export function suggestAll<L extends MatchLine>(lines: readonly L[], context: MatchContext): Map<L, Suggestion> {
  const out = new Map<L, Suggestion>()
  let { moves, invoices } = context
  for (const line of lines) {
    const found = suggest(line, { ...context, moves, invoices })
    if (!found) continue
    out.set(line, found)
    if (found.kind === 'move') moves = moves.filter((m) => m.id !== found.moveId)
    if (found.kind === 'payment' && found.invoiceId)
      invoices = invoices
        .map((i) => (i.id === found.invoiceId ? { ...i, residual: i.residual.subtract(abs(line.amount)) } : i))
        .filter((i) => !i.residual.isZero())
  }
  return out
}
