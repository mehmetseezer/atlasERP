import { describe, expect, it } from 'vitest'
import { Money } from '@atlas/kernel'
import { ROLES, defaultRules, sameRule, selectRule, withAncestors, type Rule, type RuleContext } from '../../domain/mapping.ts'
import { cashEntryLines, depreciationLines, disposalLines, instrumentLines, invoiceLines, paymentLines, payrollLines, revaluationLines, severanceProvisionLines, stockLines, terminationLines, toLocal, type DraftLine, type InstrumentSource, type InvoiceSource } from '../../domain/posting.ts'
import { chartTemplate } from '../../domain/chart.ts'

const rule = (over: Partial<Rule>): Rule => ({
  id: 'r',
  eventType: '',
  role: 'sales_goods',
  partnerGroupId: null,
  categoryId: null,
  taxId: null,
  currencyCode: null,
  costCenterId: null,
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
  costCenters: [],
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
  it('masraf merkezi koşulu alt merkezleri kapsar; en yakın merkezin kuralı geçerlidir', () => {
    const wages = (over: Partial<Rule>) => rule({ role: 'payroll_cost_production', accountCode: '730', ...over })
    const rules = [wages({ id: 'genel' }), wages({ id: 'fabrika', costCenterId: 'fabrika' }), wages({ id: 'hat', costCenterId: 'hat' })]
    const at = (...costCenters: string[]) => pick(rules, { role: 'payroll_cost_production', costCenters })
    expect([at(), at('bakim', 'fabrika'), at('hat', 'fabrika')]).toEqual(['genel', 'fabrika', 'hat'])
    expect(sameRule(rules[1]!, rules[2]!)).toBe(false)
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
    expect(
      text(paymentLines({ ...sum, ...bank, direction: 'out', method: 'credit_card', bankAccountType: 'pos' }, ['customer']))
    ).toEqual(['A pos 10.00', 'B customer 10.00'])
    const entry = { ...sum, ...place, bankAccountType: '', targetCashboxId: null, targetBankAccountId: null, targetBankAccountType: '' }
    expect(text(cashEntryLines({ ...entry, type: 'out' }))).toEqual(['B cash_entry_out 10.00', 'A cash 10.00'])
    // Fişte seçilen karşılık ve kapatılan talepler genel karşı hesabın yerine geçer (ADR-0071).
    expect(text(cashEntryLines({ ...entry, type: 'out', purpose: 'tax' }))).toEqual(['B cash_tax 10.00', 'A cash 10.00'])
    const settles = [{ sourceType: 'payroll.advance', amount: '4.00' }, { sourceType: 'payroll.slip', amount: '6.00' }]
    expect(text(cashEntryLines({ ...entry, type: 'out', settles }))).toEqual(['B cash_employee_advance 4.00', 'B payroll_net 6.00', 'A cash 10.00'])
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

describe('bordro satırları', () => {
  const center = {
    costCenter: 'URT', gross: '50000.00', sgkEmployee: '7000.00', unemploymentEmployee: '500.00', incomeTax: '2000.00', stampTax: '100.00',
    deductions: '3000.00', payable: '37400.00', sgkEmployer: '10875.00', unemploymentEmployer: '1000.00', incentive: '2500.00',
    deductionLines: [{ account: 'advance', amount: '1000.00' }, { account: 'garnishment', amount: '2000.00' }],
  }
  const lines = (...costCenters: Array<typeof center>) =>
    payrollLines({ costCenters }, (code) => (code === 'URT' ? { id: 'urt', type: 'production' } : undefined))

  it('gider brüt ve işveren paylarıdır; teşvik SGK borcundan düşülür ve gelir yazılır; fiş dengelidir', () => {
    const found = lines(center)
    expect(found.map((l) => [l.role, l.side, l.amount.toDecimalString()])).toEqual([
      ['payroll_cost_production', 'debit', '61875.00'],
      ['payroll_net', 'credit', '37400.00'],
      ['payroll_income_tax', 'credit', '2000.00'],
      ['payroll_stamp_tax', 'credit', '100.00'],
      ['payroll_sgk', 'credit', '15375.00'],
      ['payroll_unemployment', 'credit', '1500.00'],
      ['payroll_advance', 'credit', '1000.00'],
      ['payroll_garnishment', 'credit', '2000.00'],
      ['payroll_incentive', 'credit', '2500.00'],
    ])
    expect(found[0]!.costCenterId).toBe('urt')
    expect(() => toLocal(found, '1')).not.toThrow()
  })
  it('merkezi boş personel yönetim gideridir; sıfır tutar satır üretmez; dökümsüz kesinti diğer kesintidir', () => {
    const { deductionLines: _, ...plain } = { ...center, costCenter: '', incentive: '0.00', stampTax: '0.00' }
    const roles = lines(plain as typeof center).map((l) => l.role)
    expect(roles[0]).toBe('payroll_cost_admin')
    expect(roles).toContain('payroll_deduction')
    expect(roles).not.toContain('payroll_incentive')
    expect(roles).not.toContain('payroll_stamp_tax')
  })
  it('kesintilerin karşılıkları tutarı bozarsa fiş dengelenemez; tanınmayan karşılık reddedilir', () => {
    expect(() => toLocal(lines({ ...center, deductionLines: [{ account: 'advance', amount: '1.00' }] }), '1')).toThrow(/tutmuyor/)
    expect(() => lines({ ...center, deductionLines: [{ account: 'maas', amount: '1.00' }] })).toThrow(/bilinmeyen/)
  })
})

describe('stok, sabit kıymet ve çıkış hesabı satırları', () => {
  const text = (lines: DraftLine[]) => lines.map((l) => `${l.role} ${l.side === 'debit' ? 'B' : 'A'} ${l.amount.toDecimalString()}`)
  const entry = (accountRole: 'cogs' | 'variance' | 'inventory', value: string) => ({ variantId: 'v', accountRole, value })

  it('tedarikçi girişi satır üretmez; aynı kayıt türü işaretine göre taraf değiştirir; TL dışı değer reddedilir', () => {
    expect(stockLines({ currencyCode: 'TRY', entries: [entry('inventory', '50.00'), entry('cogs', '0.00')] })).toEqual([])
    expect(text(stockLines({ currencyCode: 'TRY', entries: [entry('cogs', '-10.00')] }))).toEqual(['stock_cogs B 10.00', 'purchase_goods A 10.00'])
    // Düzeltmede artı `variance` çıkmış malın maliyet artışıdır: stok azalır.
    expect(text(stockLines({ currencyCode: 'TRY', adjusts: 'receipt', entries: [entry('inventory', '6.00'), entry('variance', '4.00')] }))).toEqual(['stock_price_variance B 4.00', 'purchase_goods A 4.00'])
    // Masraf payı ara hesaptan stoka ve çıkmış malın maliyetine geçer; geri almada taraflar yer değiştirir.
    expect(text(stockLines({ currencyCode: 'TRY', adjusts: 'landed', entries: [entry('inventory', '6.00'), entry('variance', '-4.00')] }))).toEqual([
      'purchase_goods B 6.00', 'stock_landed_cost A 6.00', 'stock_landed_cost B 4.00', 'stock_price_variance A 4.00',
    ])
    expect(() => stockLines({ currencyCode: 'EUR', entries: [] })).toThrow(/EUR/)
  })

  it('elden çıkarmada zarar ve kâr; hesap grubu yoksa diğer maddi duran varlık, tanınmayan grup reddedilir', () => {
    const doc = { kind: 'sale', cost: '100.00', accumulated: '30.00', saleAmount: '50.00', accountGroup: 'rights' }
    expect(text(disposalLines(doc))).toEqual(['accumulated_intangible B 30.00', 'sales_asset B 50.00', 'asset_rights A 100.00', 'asset_loss B 20.00'])
    expect(text(disposalLines({ ...doc, saleAmount: '70.00' }))).toHaveLength(3)
    expect(text(depreciationLines({ lines: [{ costCenter: '', amount: '5.00' }] }, () => undefined))).toEqual(['depreciation_admin B 5.00', 'accumulated_tangible A 5.00'])
    expect(() => disposalLines({ ...doc, accountGroup: 'uçak' })).toThrow(/uçak/)
  })

  it('kıdem karşılığının artışı gidere borç, azalışı alacak yazılır', () => {
    const doc = { costCenters: [{ costCenter: 'A', change: '100.00' }, { costCenter: 'B', change: '-40.00' }] }
    const centers: Record<string, { id: string; type: 'production' }> = { A: { id: 'a', type: 'production' } }
    expect(text(severanceProvisionLines(doc, (code) => centers[code]))).toEqual(['payroll_cost_production B 100.00', 'payroll_severance_provision A 100.00', 'payroll_cost_admin A 40.00', 'payroll_severance_provision B 40.00'])
  })

  it('yeniden değerleme farkı 522 rolüne yazılır; satışta fon birikmiş amortisman gibi kapanır (537 sıra no.lu tebliğ, örnek 2)', () => {
    const line = { accountGroup: 'machinery', costIncrease: '100.00', accumulatedIncrease: '65.00' }
    expect(text(revaluationLines({ lines: [line] }))).toEqual(['asset_machinery B 100.00', 'accumulated_tangible A 65.00', 'asset_revaluation A 35.00'])
    const sale = disposalLines({ kind: 'sale', cost: '500000.00', accumulated: '275000.00', saleAmount: '600000.00', accountGroup: 'machinery', revaluationSurplus: '35000.00' })
    expect(text(sale)).toEqual(['accumulated_tangible B 275000.00', 'asset_revaluation B 35000.00', 'sales_asset B 600000.00', 'asset_machinery A 500000.00', 'asset_gain A 410000.00'])
  })

  it('çıkış hesabı dengelidir; kesinti ayrıntısı taşımayan eski olay gerekçesiyle reddedilir', () => {
    const base = { severance: '100.00', noticePay: '50.00', leavePay: '10.00', net: '140.00' }
    const lines = terminationLines({ ...base, sgkEmployee: '1.50', sgkEmployer: '2.00', incomeTax: '17.00', stampTax: '1.50' }, () => undefined)
    expect(text(lines)).toEqual(['payroll_cost_admin B 162.00', 'payroll_net A 140.00', 'payroll_income_tax A 17.00', 'payroll_stamp_tax A 1.50', 'payroll_sgk A 3.50'])
    expect(() => terminationLines(base, () => undefined)).toThrow(/yeniden kesinleştirin/)
  })
})
