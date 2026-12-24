import { describe, expect, it } from 'vitest'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { registerModuleBuilder } from '../js/components/module_builder.js'

/** Alpine olmadan bileşenin durumu: data() ile kaydedilen işlev düz nesne döner. */
function editor() {
  let factory: (() => any) | undefined
  registerModuleBuilder({ data: (_name: string, f: () => any) => (factory = f) })
  const e = factory!()
  e.hasLines = true
  e.linesToggled()
  return e
}

describe('module builder düzenleyicisi · satırlar', () => {
  it('satır açılınca miktar × fiyat ve genel toplam hazır gelir', () => {
    expect(editor().linesPayload()).toMatchObject({
      fields: [{ name: 'description' }, { name: 'qty' }, { name: 'unitPrice' }],
      amount: { quantity: 'qty', price: 'unitPrice' },
      totals: [{ field: 'amount', label: 'Genel toplam' }],
    })
  })

  it('silinen ya da türü değişen alan tutarda ve toplamlarda kalmaz', () => {
    const e = editor()
    const qty = e.lineFields[1]
    e.totalToggled(e.totalChoices[0], true)
    e.addField(e.lineFields)
    Object.assign(e.lineFields[3], { name: 'pieces', type: 'int' })
    e.typeChanged(e.lineFields[3])
    qty.type = 'text'
    e.typeChanged(qty)
    expect(e.linesPayload()).toMatchObject({ amount: { quantity: 'pieces', price: 'unitPrice' }, totals: [{ field: 'amount' }] })

    e.remove(e.lineFields, 3)
    const left = e.linesPayload()
    expect(left).not.toHaveProperty('amount')
    expect(left).not.toHaveProperty('totals')
  })
})
