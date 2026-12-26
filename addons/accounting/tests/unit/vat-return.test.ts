import { describe, expect, it } from 'vitest'
import { local } from '../../domain/ledger.ts'
import { installments } from '../../domain/recurring.ts'
import { vatReturn, type VatDocument } from '../../domain/vat-return.ts'

const doc = (type: string, base: string, vat: string, over: Partial<VatDocument> = {}): VatDocument => ({
  type,
  rate: '1/5',
  base,
  vat,
  withholdingCode: '',
  withheld: '0.00',
  exemptionCode: '',
  ...over,
})

describe('KDV hazırlık tablosu', () => {
  it('tevkifat, iade ve sorumlu sıfatıyla KDV doğru bölüme yazılır', () => {
    const { rows, totals } = vatReturn(
      [
        doc('sale', '1000.00', '200.00'),
        doc('sale', '500.00', '100.00', { withholdingCode: '624', withheld: '20.00' }),
        doc('sale', '300.00', '0.00', { rate: '0/1', exemptionCode: '301' }),
        doc('purchase', '400.00', '80.00'),
        doc('freelance', '100.00', '20.00', { withholdingCode: '602', withheld: '18.00' }),
        doc('sale_return', '50.00', '10.00'),
        doc('purchase_return', '25.00', '5.00'),
      ],
      [{ section: 'other', description: 'Zayi mal', base: '0.00', vat: '7.00' }],
      local('30.00')
    )
    const of = (section: string) => rows.filter((r) => r.section === section).map((r) => `${r.kind} ${r.code} ${r.declared}`.replace(/ +/g, ' '))
    expect(of('taxable')).toEqual(['sale 200.00'])
    expect(of('withheld')).toEqual(['sale 624 80.00'])
    expect(of('exempt')).toEqual(['sale 301 0.00'])
    expect(of('other')).toEqual(['purchase_return 5.00', 'manual 7.00'])
    expect(of('deduction')).toEqual(['purchase 82.00', 'reverse_charge 18.00', 'sale_return 10.00'])
    expect(of('reverse_charge')).toEqual(['purchase 602 18.00'])
    // 200 + 80 + 12 = 292; indirim 110 + 30 devir = 140
    expect(totals).toMatchObject({ output: '292.00', deduction: '140.00', payable: '152.00', carriedOut: '0.00', reverseCharge: '18.00' })
    // Deftere KDV'nin tamamı yazılır: 391 = 300 − 10 + 7, 191 = 100 − 5
    expect(totals).toMatchObject({ expectedOutputAccount: '297.00', expectedInputAccount: '95.00' })
  })
  it('indirim fazlaysa sonraki döneme devreder', () => {
    expect(vatReturn([doc('purchase', '100.00', '20.00')], [], local('5.00')).totals).toMatchObject({ payable: '0.00', carriedOut: '25.00' })
  })
})

describe('Dağıtım taksitleri', () => {
  it('ay sonlarına bölünür ve toplam korunur', () => {
    const plan = installments('100.00', '2026-11', 3)
    expect(plan.map((i) => i.date)).toEqual(['2026-11-30', '2026-12-31', '2027-01-31'])
    expect(plan.reduce((s, i) => s.add(local(i.amount)), local('0')).toDecimalString()).toBe('100.00')
  })
})
