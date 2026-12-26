import { describe, expect, it } from 'vitest'
import { Money } from '@atlas/kernel'
import { ZERO, local } from '../../domain/ledger.ts'
import { balanceSheetRows, costTarget, incomeResult, incomeRows, statementAmounts, yearBefore } from '../../domain/statements.ts'
import { planYearEnd, suggestedTax, type Posting, type YearEndPlan } from '../../domain/year-end.ts'

const post = (code: string, balance: string, over: Partial<Posting> = {}): Posting => ({
  accountId: code,
  code,
  currency: 'TRY',
  partnerId: null,
  partnerCode: '',
  partnerName: '',
  cashboxId: null,
  bankAccountId: null,
  costCenterId: null,
  centerType: '',
  local: local(balance),
  amount: local(balance),
  ...over,
})
const plan = (postings: Posting[], tax = '0', missing: string[] = []) =>
  planYearEnd({ postings, tax: local(tax), account: (code) => (missing.includes(code) ? undefined : { id: code, code }) })
const flat = (p: YearEndPlan, step: string) =>
  (p.entries.find((e) => e.step === step)?.lines ?? []).map((l) => [l.code, l.debit.toDecimalString(), l.credit.toDecimalString()])
const isBalanced = (p: YearEndPlan) =>
  p.entries.every((e) => e.lines.reduce((t, l) => t.add(l.debit).subtract(l.credit), ZERO).isZero())

describe('mali tablolar', () => {
  const books = [
    { code: '102', balance: local('900') },
    { code: '257', balance: local('-50') },
    { code: '320', balance: local('-100') },
    { code: '500', balance: local('-700') },
    { code: '600', balance: local('-400') },
    { code: '610', balance: local('20') },
    { code: '621', balance: local('100') },
    { code: '770', balance: local('200') },
    { code: '720', balance: local('30') },
  ]
  it('gider hesabının hedefi: 7/A grubundan, 7/B masraf merkezinden', () => {
    expect(['710', '740', '750', '760.01', '771', '780'].map((c) => costTarget(c))).toEqual(['151', '622', '630', '631', '632', '660'])
    expect([costTarget('791', 'production'), costTarget('791', 'sales'), costTarget('793'), costTarget('797', 'sales'), costTarget('790')]).toEqual(
      ['151', '631', '632', '660', '632']
    )
  })
  it('gelir tablosu: ara toplamlar yürür, yansıtılmamış gider fonksiyonuna eklenir, üretim gideri girmez', () => {
    const a = statementAmounts(books)
    const rows = incomeRows([a], (c) => c)
    const of = (label: string) => rows.find((r) => r.label === label)!.amounts[0]!.toDecimalString()
    expect([of('Net satışlar'), of('Brüt satış kârı veya zararı'), of('Faaliyet kârı veya zararı'), of('Dönem net kârı veya zararı')]).toEqual([
      '380.00',
      '280.00',
      '80.00',
      '80.00',
    ])
    expect(rows.find((r) => r.code === '632')!.amounts[0]!.toDecimalString()).toBe('-200.00')
    expect(incomeResult(a).toDecimalString()).toBe('80.00')
    expect(a.unreflected.toDecimalString()).toBe('230.00')
  })
  it('bilanço: aktif pasife eşit, dönem kârı 590 satırında, düzenleyici hesap eksi, üretim gideri 151’de', () => {
    const { assets, liabilities } = balanceSheetRows([statementAmounts(books), statementAmounts([])], (c) => c)
    const of = (rows: typeof assets, code: string) => rows.find((r) => r.code === code && r.kind === 'account')?.amounts.map(String)
    expect(assets.at(-1)!.amounts[0]!.toDecimalString()).toBe('880.00')
    expect(liabilities.at(-1)!.amounts[0]!.toDecimalString()).toBe('880.00')
    expect([of(assets, '257')![0], of(assets, '151')![0], of(liabilities, '590')![0]]).toEqual(
      ['-50.00', '30.00', '80.00'].map((v) => String(local(v)))
    )
    expect(of(liabilities, '590')).toHaveLength(2)
  })
  it('geçen yılın aynı günü', () => {
    expect([yearBefore('2024-02-29'), yearBefore('2026-03-31')]).toEqual(['2023-02-28', '2025-03-31'])
  })
})

describe('yıl sonu kapanışı (iş kuralı 9, kabul 7)', () => {
  const books = [
    post('102', '950'),
    post('193', '30'),
    post('500', '-700'),
    post('600', '-600'),
    post('621', '100'),
    post('770', '200', { costCenterId: 'm1' }),
    post('770', '20', { costCenterId: 'm2' }),
  ]
  it('gider yansıtılır, vergi karşılığı ayrılır, sonuç 590’a geçer; açılışta yalnızca bilanço hesapları vardır', () => {
    const p = plan(books, '70')
    expect(isBalanced(p)).toBe(true)
    expect(flat(p, 'cost')).toEqual([
      ['632', '220.00', '0.00'],
      ['771', '0.00', '220.00'],
      ['771', '220.00', '0.00'],
      ['770', '0.00', '200.00'],
      ['770', '0.00', '20.00'],
    ])
    expect(flat(p, 'tax')).toEqual([
      ['691', '70.00', '0.00'],
      ['370', '0.00', '70.00'],
      ['371', '30.00', '0.00'],
      ['193', '0.00', '30.00'],
    ])
    expect(flat(p, 'result')).toEqual([
      ['600', '600.00', '0.00'],
      ['690', '0.00', '600.00'],
      ['690', '390.00', '0.00'],
      ['621', '0.00', '100.00'],
      ['632', '0.00', '220.00'],
      ['691', '0.00', '70.00'],
      ['690', '210.00', '0.00'],
      ['692', '0.00', '210.00'],
      ['692', '210.00', '0.00'],
      ['590', '0.00', '210.00'],
    ])
    expect(flat(p, 'opening')).toEqual([
      ['102', '950.00', '0.00'],
      ['371', '30.00', '0.00'],
      ['370', '0.00', '70.00'],
      ['500', '0.00', '700.00'],
      ['590', '0.00', '210.00'],
    ])
    expect(flat(p, 'transfer')).toEqual([
      ['590', '210.00', '0.00'],
      ['570', '0.00', '210.00'],
    ])
    expect([p.profitBeforeTax, p.netProfit].map((m) => m.toDecimalString())).toEqual(['280.00', '210.00'])
  })
  it('zarar 591’e, yeni yılda 580’e yazılır', () => {
    const p = plan([post('102', '60'), post('500', '-100'), post('770', '40')])
    expect(isBalanced(p)).toBe(true)
    expect(p.netProfit.toDecimalString()).toBe('-40.00')
    expect(flat(p, 'opening')).toContainEqual(['591', '40.00', '0.00'])
    expect(flat(p, 'transfer')).toEqual([
      ['580', '40.00', '0.00'],
      ['591', '0.00', '40.00'],
    ])
  })
  it('7/B giderleri 798 üzerinden masraf merkezinin fonksiyonuna gider', () => {
    const p = plan([post('102', '-90'), post('791', '50', { centerType: 'sales', costCenterId: 's' }), post('797', '40')])
    expect(flat(p, 'cost').slice(0, 4)).toEqual([
      ['631', '50.00', '0.00'],
      ['798', '0.00', '50.00'],
      ['660', '40.00', '0.00'],
      ['798', '0.00', '40.00'],
    ])
    expect(isBalanced(p)).toBe(true)
  })
  it('cari ve döviz kırılımı açılışa taşınır; kur, bakiyenin ortalamasıdır', () => {
    const usd = (balance: string, amount: string, partnerId: string) =>
      post('120', balance, { currency: 'USD', amount: Money.parse(amount, 'USD'), partnerId, partnerName: partnerId })
    const p = plan([usd('300', '10', 'a'), usd('330', '10', 'a'), usd('-40', '-1', 'b'), usd('5', '0', 'c'), post('500', '-595')])
    const lines = p.entries.find((e) => e.step === 'opening')!.lines
    expect(lines.filter((l) => l.code === '120').map((l) => [l.partnerId, l.currency, l.amountCurrency.toDecimalString(), l.rate])).toEqual([
      ['a', 'USD', '20.00', '31.5'],
      ['c', 'TRY', '5.00', '1'],
      ['b', 'USD', '1.00', '40'],
    ])
  })
  it('kayıt alamayan hesap bildirilir; boş yılda fiş oluşmaz', () => {
    expect(plan([post('102', '-10'), post('770', '10')], '0', ['632']).missing).toEqual(['632'])
    expect(plan([])).toMatchObject({ entries: [], missing: [] })
  })
  it('önerilen vergi karşılığı', () => {
    expect([suggestedTax(local('1000.10'), '25'), suggestedTax(local('100'), '12.5'), suggestedTax(local('-5'), '25'), suggestedTax(local('5'), '')].map((m) => m.toDecimalString())).toEqual(
      ['250.03', '12.50', '0.00', '0.00']
    )
  })
})
