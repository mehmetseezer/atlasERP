/** Dönem boyu süren ticaret: kurumsal müşterilere düzenli satış, iki haftada bir alım. Rapor ve panoları besler. */
import type { Demo } from '../demo.ts'
import type { CustomerKey } from '../setup/partners.ts'
import { billPurchase, buy, invoiceSale, moveGoods, sell, settleRest } from '../trade.ts'

/** Mal beş günde gelir; satıcı faturası bir ay sonra ödenir */
const supply = (offset: number) => async (d: Demo) => {
  const { w, partners } = d
  await w.at(offset, '14:00')
  const order = await buy(d, partners.koltuk, [['koltukSiyah', 175]], { expectedDate: w.day(offset + 5) })
  await w.at(offset + 5, '14:00')
  await moveGoods(d, 'purchase.order', order.id)
  const bill = await billPurchase(d, order.id)
  if (offset + 35 > 0) return
  await w.at(offset + 35, '14:30')
  await settleRest(d, 'out', bill.id)
}

/** Satış, sevk ve fatura; tahsilat bir ay sonra gelir, her altıncı fatura gecikir */
const sale = (offset: number, buyer: CustomerKey, chairs: number, lamps: number, paid: number) => async (d: Demo) => {
  const { w, partners } = d
  await w.at(offset, '13:00')
  const order = await sell(d, partners[buyer], lamps ? [['koltukSiyah', chairs], ['kurulum', lamps]] : [['koltukSiyah', chairs]])
  if (offset + 3 > 0) return
  await w.at(offset + 3, '13:00')
  await moveGoods(d, 'sales.order', order.id)
  const invoice = await invoiceSale(d, order.id)
  if (offset + paid > 0) return
  await w.at(offset + paid, '13:30')
  await settleRest(d, 'in', invoice.id)
}

const BUYERS: readonly CustomerKey[] = ['delta', 'marmara', 'bilim', 'anka', 'ege']
const numbered = (prefix: string, index: number) => `${prefix}-${String(index + 1).padStart(2, '0')}`

export const STEADY_TRADE = [
  ...Array.from({ length: 8 }, (_, i) => ({ name: numbered('duzenli-alim', i), play: supply(-120 + i * 14) })),
  ...Array.from({ length: 27 }, (_, i) => ({ name: numbered('duzenli-satis', i), play: sale(-112 + i * 4, BUYERS[i % BUYERS.length]!, 36 + ((i * 7) % 22), i % 3 ? 0 : 6, i % 6 === 5 ? 70 : 28 + (i % 4) * 3) })),
]
