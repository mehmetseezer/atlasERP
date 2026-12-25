import { describe, expect, it } from 'vitest'
import { Money } from '@atlas/kernel'
import { ROLES, defaultRules, sameRule, selectRule, withAncestors, type Rule, type RuleContext } from '../../domain/mapping.ts'
import { cashEntryLines, instrumentLines, invoiceLines, paymentLines, toLocal, type DraftLine, type InstrumentSource, type InvoiceSource } from '../../domain/posting.ts'
import { chartTemplate } from '../../domain/chart.ts'

const rule = (over: Partial<Rule>): Rule => ({
  id: 'r',
  eventType: '',
  role: 'sales_goods',
  partnerGroupId: null,
  categoryId: null,
  taxId: null,
  currencyCode: null,
  priority: 0,
  accountCode: '600',
  ...over,
})
const context: RuleContext = {
  eventType: 'finance.invoice-posted.v1',
  role: 'sales_goods',
  costSet: '7A',
  currencyCode: 'TRY',
  partnerGroups: ['bayi', 'yurtici'],
  categories: ['gomlek', 'giyim'],
  taxId: null,
}
const pick = (rules: Rule[], over: Partial<RuleContext> = {}) => selectRule(rules, { ...context, ...over })?.id

describe('hesap belirleme kuralı seçimi', () => {
  it('koşulu çok olan, eşitse en yakın üst kayda bağlı olan kural geçerlidir; öncelik hepsinin önündedir', () => {
    const general = rule({ id: 'genel' })
    const parent = rule({ id: 'giyim', categoryId: 'giyim' })
    const near = rule({ id: 'gomlek', categoryId: 'gomlek' })
    expect(pick([general, parent])).toBe('giyim')
    expect(pick([general, parent, near])).toBe('gomlek')
    expect(pick([near, rule({ id: 'iki', categoryId: 'giyim', partnerGroupId: 'yurtici' })])).toBe('iki')
    expect(pick([near, rule({ id: 'once', priority: 5 })])).toBe('once')
    expect(pick([general, rule({ id: 'olay', eventType: context.eventType })])).toBe('olay')
  })
  it('koşulu tutmayan kural geçerli değildir; hiçbiri tutmazsa kural yoktur', () => {
    expect(pick([rule({ categoryId: 'mobilya' })])).toBeUndefined()
    expect(pick([rule({ currencyCode: 'USD' })])).toBeUndefined()
    expect(pick([rule({ eventType: 'finance.payment-posted.v1' })])).toBeUndefined()
    expect(pick([rule({ categoryId: 'giyim' })], { categories: [] })).toBeUndefined()
  })
  it('7. sınıf hesabı mali yılın maliyet seçeneğine göre seçilir', () => {
    const rules = [rule({ id: 'a', accountCode: '770' }), rule({ id: 'b', accountCode: '793' })]
    expect(pick(rules)).toBe('a')
    expect(pick(rules, { costSet: '7B' })).toBe('b')
    expect(sameRule(rules[0]!, rules[1]!)).toBe(false)
    expect(sameRule(rules[0]!, rule({ accountCode: '600' }))).toBe(true)
  })
  it('varsayılan kuralların hesapları planda vardır; üst kayıt zinciri döngüde takılmaz', () => {
    const codes = new Set(chartTemplate().filter((a) => a.isPostable).map((a) => a.code))
    for (const d of defaultRules()) expect(codes.has(d.accountCode), d.accountCode).toBe(true)
    expect(ROLES.cash_entry_out.defaults).toEqual([])
    const loop = [
      { id: 'a', parentId: 'b' },
      { id: 'b', parentId: 'a' },
    ]
    expect(withAncestors('a', loop)).toEqual(['a', 'b'])
    expect(withAncestors(null, loop)).toEqual([])
  })
})

const text = (lines: readonly DraftLine[]) =>
  lines.map((l) => `${l.side === 'debit' ? 'B' : 'A'} ${l.role} ${l.amount.toDecimalString()}`)
const vat = { taxId: 'kdv', type: 'vat', amount: '2000.00', withheldAmount: '0.00' }
const invoice = (over: Partial<InvoiceSource>): InvoiceSource => ({
  type: 'sale',
  currencyCode: 'TRY',
  totals: { payable: '12000.00', payableLocal: '12000.00' },
  lines: [{ accountRole: 'goods', variantId: 'v', netAmount: '10000.00', taxAmount: '2000.00' }],
  taxes: [vat],
  ...over,
})

describe('belgeden fiş taslağı (iş kuralı 5)', () => {
  it('satış, alış ve iadelerin tarafları', () => {
    expect(text(invoiceLines(invoice({}), false))).toEqual([
      'B customer 12000.00',
      'A sales_goods 10000.00',
      'A vat_output 2000.00',
    ])
    expect(text(invoiceLines(invoice({ type: 'purchase' }), false))).toEqual([
      'A supplier 12000.00',
      'B purchase_goods 10000.00',
      'B vat_input 2000.00',
    ])
    expect(text(invoiceLines(invoice({ type: 'sale_return' }), false))).toEqual([
      'A customer 12000.00',
      'B sales_return 10000.00',
      'B vat_output 2000.00',
    ])
    expect(text(invoiceLines(invoice({ type: 'purchase_return' }), false))).toEqual([
      'B supplier 12000.00',
      'A purchase_goods 10000.00',
      'A vat_input 2000.00',
    ])
  })
  it('tevkifat ve stopaj satışta alacak, alışta borçtur', () => {
    const taxes = [
      { ...vat, withheldAmount: '1000.00' },
      { taxId: 'stopaj', type: 'income_withholding', amount: '500.00', withheldAmount: '500.00' },
    ]
    const totals = { payable: '10500.00', payableLocal: '10500.00' }
    expect(text(invoiceLines(invoice({ taxes, totals }), false))).toEqual([
      'B customer 10500.00',
      'A sales_goods 10000.00',
      'A vat_output 2000.00',
      'B vat_withheld_sale 1000.00',
      'B income_tax_sale 500.00',
    ])
    expect(text(invoiceLines(invoice({ type: 'purchase', taxes, totals }), false)).slice(3)).toEqual([
      'A vat_withheld_purchase 1000.00',
      'A income_tax_purchase 500.00',
    ])
  })
  it('yurt dışındaki cariye KDV hesaplanmayan satır yurt dışı satıştır; KDV varsa yurt içi', () => {
    const free = [{ accountRole: 'goods', variantId: null, netAmount: '10.00', taxAmount: '0.00' }]
    const totals = { payable: '10.00', payableLocal: '10.00' }
    expect(text(invoiceLines(invoice({ lines: free, taxes: [], totals }), true))[1]).toBe('A sales_export 10.00')
    expect(text(invoiceLines(invoice({ lines: free, taxes: [], totals }), false))[1]).toBe('A sales_goods 10.00')
    expect(text(invoiceLines(invoice({}), true))[1]).toBe('A sales_goods 10000.00')
  })
  it('tahsilat, ödeme, kasa fişi ve virman', () => {
    const place = { cashboxId: 'k', bankAccountId: null }
    const bank = { cashboxId: null, bankAccountId: 'b' }
    const sum = { currencyCode: 'TRY', amount: '10.00', amountLocal: '10.00' }
    const pay = (direction: 'in' | 'out', method: string, roles: string[]) =>
      text(paymentLines({ ...sum, ...(method === 'cash' ? place : bank), direction, method }, roles))
    expect(pay('in', 'cash', ['customer'])).toEqual(['B cash 10.00', 'A customer 10.00'])
    expect(pay('in', 'credit_card', ['customer', 'supplier'])).toEqual(['B pos 10.00', 'A customer 10.00'])
    expect(pay('out', 'bank', ['supplier'])).toEqual(['A bank 10.00', 'B supplier 10.00'])
    expect(pay('out', 'bank', ['customer'])).toEqual(['A bank 10.00', 'B customer 10.00'])
    const entry = { ...sum, ...place, bankAccountType: '', targetCashboxId: null, targetBankAccountId: null, targetBankAccountType: '' }
    expect(text(cashEntryLines({ ...entry, type: 'out' }))).toEqual(['B cash_entry_out 10.00', 'A cash 10.00'])
    expect(
      text(cashEntryLines({ ...entry, type: 'transfer', targetBankAccountId: 'b', targetBankAccountType: 'pos' }))
    ).toEqual(['B pos 10.00', 'A cash 10.00'])
  })
  it('dövizli belgede kuruş farkı en büyük satıra yazılır, cari tutarı değişmez; tutarsız belge reddedilir', () => {
    const eur = (amount: string) => Money.parse(amount, 'EUR')
    const lines = [
      { side: 'debit' as const, amount: eur('0.99'), local: Money.parse('33.17', 'TRY') },
      { side: 'credit' as const, amount: eur('0.33') },
      { side: 'credit' as const, amount: eur('0.33') },
      { side: 'credit' as const, amount: eur('0.33') },
    ]
    const local = toLocal(lines, '33.5').map((m) => m.toDecimalString())
    expect(local[0]).toBe('33.17')
    expect(local.slice(1).reduce((s, v) => s + Math.round(Number(v) * 100), 0)).toBe(3317)
    expect(() => toLocal([lines[0]!, lines[1]!], '33.5')).toThrow(/tutmuyor/)
  })
})

describe('çek/senet bordrosu satırları', () => {
  const roles = (id: string) => (id === 'sup' ? ['supplier'] : ['customer'])
  const slip = (from: string, to: string, over: Partial<InstrumentSource> = {}): InstrumentSource => ({
    direction: 'received',
    kind: 'cheque',
    currencyCode: 'TRY',
    cashboxId: null,
    bankAccountId: 'b1',
    instruments: [
      {
        serialNo: 'A1',
        dueDate: '2026-08-01',
        fromState: from,
        toState: to,
        partnerId: 'cus',
        endorsedToPartnerId: from === 'endorsed' || to === 'endorsed' ? 'sup' : null,
        rate: '1',
        amount: '100.00',
        amountLocal: '100.00',
      },
    ],
    ...over,
  })
  const pair = (doc: InstrumentSource) => instrumentLines(doc, roles).map((l) => `${l.side}:${l.role}:${l.partnerId ?? ''}`)

  it('her geçiş değeri eski yerinden yeni yerine taşır', () => {
    expect(pair(slip('draft', 'portfolio'))).toEqual(['debit:cheque_portfolio:cus', 'credit:customer:cus'])
    expect(pair(slip('portfolio', 'endorsed'))).toEqual(['debit:supplier:sup', 'credit:cheque_portfolio:cus'])
    expect(pair(slip('bank_collection', 'paid'))).toEqual(['debit:bank:', 'credit:cheque_collection:cus'])
    expect(pair(slip('endorsed', 'bounced'))).toEqual(['debit:customer:cus', 'credit:supplier:sup'])
    expect(pair(slip('bounced', 'returned'))).toEqual([])
  })

  it('verilen evrakta taraflar terstir', () => {
    const issued = { direction: 'issued', kind: 'note' } as const
    expect(pair(slip('draft', 'issued', issued))).toEqual(['debit:customer:cus', 'credit:note_issued:cus'])
    expect(pair(slip('issued', 'paid', { ...issued, cashboxId: 'k1', bankAccountId: null }))).toEqual([
      'debit:note_issued:cus',
      'credit:cash:',
    ])
  })
})
