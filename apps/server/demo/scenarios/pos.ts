/** Mağaza: kasalar, vardiyalar, fişler, iade, hediye kartı ve kasa farkı. */
import { createHash } from 'node:crypto'
import * as finance from '@atlas/addon-finance/contracts'
import * as pos from '@atlas/addon-pos/contracts'
import type { Demo } from '../demo.ts'
import type { ProductKey } from '../setup/catalog.ts'
import { demoTckn } from '../setup/identifiers.ts'

const MANAGER_PIN = '2580'
/** Bu tutardan sonra kasa fiş yerine fatura ister. */
const INVOICE_LIMIT = 12_000
type Cart = ReadonlyArray<readonly [ProductKey, qty: number]>
/** Günlerin sepetleri; ödeme sırayla nakit, kart ve karışıktır */
const DAYS: ReadonlyArray<readonly [offset: number, ...carts: Cart[]]> = [
  [-30, [['lamba', 1]], [['organizer', 2], ['temizleyici', 1]], [['koltukSiyah', 1]]],
  [-27, [['temizleyici', 3]], [['lamba', 2], ['organizer', 1]]],
  [-23, [['masa', 1], ['lamba', 1]], [['organizer', 4]], [['temizleyici', 2]], [['lamba', 1]]],
  [-19, [['koltukSiyah', 2]], [['organizer', 1]]],
  [-15, [['keson', 1]], [['lamba', 2]], [['temizleyici', 4], ['organizer', 2]]],
  [-10, [['masa', 1], ['koltukSiyah', 1]], [['lamba', 1]], [['organizer', 3]]],
  [-6, [['organizer', 2]], [['temizleyici', 2]], [['koltukSiyah', 1], ['lamba', 1]]],
  [-2, [['lamba', 3]], [['organizer', 5]], [['masa', 1]]],
]

export async function posSetup({ w, partners, catalog, company }: Demo): Promise<void> {
  await w.at(-35, '10:00')
  const settings = await w.ask(pos.GetPosSettings, {})
  await w.run(pos.UpdatePosSettings, { ...settings, postInvoice: false, discountLimit: '10', differenceLimit: '50' })
  const store = await w.run(pos.CreateStore, { code: 'KDK', name: 'Kadıköy mağazası', warehouseId: catalog.warehouses.store, pricelistId: catalog.lists.store, customerId: partners.perakende, managerId: w.user('magaza'), address: 'Kadıköy / İstanbul', active: true })
  await w.run(pos.CreateRegister, { code: 'KS-1', name: 'Ana kasa', storeId: store.id, cashboxId: company.storeCashbox, cardAccountId: company.posBank, ecrProvider: 'test', ecrDeviceId: 'DENEME-1', active: true })
  await w.run(pos.CreateCashier, { storeId: store.id, userId: w.user('kasiyer'), role: 'cashier' })
  const manager = await w.run(pos.CreateCashier, { storeId: store.id, userId: w.user('magaza'), role: 'manager' })
  await w.run(pos.SetCashierPin, { id: manager.id, pin: MANAGER_PIN })
}

export async function posDays({ w, catalog }: Demo): Promise<void> {
  await w.at(-30, '09:50')
  const register = (await w.ask(pos.ListRegisters, {}))[0]!
  const managerId = (await w.ask(pos.ListCashiers, {})).find((c) => c.userId === w.user('magaza'))!.id
  let receiptNo = 0
  /** Kasa ekranının ürettiği fiş kimliğinin yerine geçen, her kurulumda aynı kalan UUID */
  const uuid = () => createHash('sha256').update(`demo-fis-${++receiptNo}`).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-8$4-$5')
  const approve = async (purpose: pos.ApprovalPurpose) => {
    const result = await w.run(pos.RequestApproval, { registerId: register.id, managerId, pin: MANAGER_PIN, purpose }, 'kasiyer')
    if (!result.approved) throw new Error(result.message)
    return result.approvalId
  }
  const price = async (cart: Cart) => {
    const lines = cart.map(([key, qty]) => ({ variantId: catalog.variants[key], uomCode: 'C62', qty: String(qty) }))
    const prices = await w.ask(pos.PriceCart, { registerId: register.id, lines }, 'kasiyer')
    return lines.map((l, i) => ({ ...l, unitPrice: prices[i]!.unitPrice }))
  }
  const total = (lines: ReadonlyArray<{ qty: string; unitPrice: string }>) => lines.reduce((sum, l) => sum + Number(l.qty) * Number(l.unitPrice), 0)
  const checkout = async (cart: Cart, payments: (amount: number) => pos.CheckoutInput['payments']) => {
    const lines = await price(cart)
    const amount = total(lines)
    // Fatura sınırını aşan satışta fiş yerine alıcı adına e-Arşiv kesilir
    const document = amount >= INVOICE_LIMIT ? { buyer: { taxId: demoTckn(12), name: 'Mert Uysal', street: 'Örnek Sokak 5', district: 'Kadıköy', city: 'İstanbul' } } : { ecrReceiptNo: `DNM-${String(receiptNo + 1).padStart(5, '0')}` }
    const { receipt } = await w.run(pos.BeginSale, { uuid: uuid(), registerId: register.id, lines, payments: payments(amount), ...document }, 'kasiyer')
    return receipt
  }
  const cash = (amount: number) => [{ method: 'cash' as const, amount: amount.toFixed(2), tendered: (Math.ceil(amount / 200) * 200).toFixed(2) }]
  const card = (amount: number) => [{ method: 'card' as const, amount: amount.toFixed(2), cardLast4: '4242' }]
  const mixed = (amount: number) => (amount > 400 ? [...cash(200), ...card(amount - 200)] : card(amount))
  const methods = [cash, card, mixed]

  /** Vardiyanın toplu faturalarını finans kesinleştirir; iadeninki için belge numarası gerekir. */
  const postShift = async (id: string, offset: number) => {
    const { invoiceId, returnInvoiceId } = await w.ask(pos.GetShift, { id })
    if (invoiceId) await w.step(finance.PostInvoice, finance.GetInvoice, invoiceId, {}, 'finans')
    if (!returnInvoiceId) return
    const back = await w.ask(finance.GetInvoice, { id: returnInvoiceId })
    await w.act(finance.UpdateInvoice, back, { partnerId: back.partnerId, invoiceDate: back.invoiceDate, currencyCode: back.currencyCode, supplierInvoiceNo: `GP-${w.day(offset).replaceAll('-', '')}` }, 'finans')
    await w.step(finance.PostInvoice, finance.GetInvoice, returnInvoiceId, {}, 'finans')
  }

  for (const [day, [offset, ...carts]] of DAYS.entries()) {
    await w.at(offset, '10:00')
    const shift = await w.run(pos.OpenShift, { registerId: register.id, openingCash: '1000' }, 'kasiyer')
    let hour = 11
    let last: pos.ReceiptDto | undefined
    for (const [index, cart] of carts.entries()) {
      await w.at(offset, `${hour++}:20`)
      last = await checkout(cart, methods[(index + day) % 3]!)
    }
    if (offset === -23) {
      await w.at(offset, `${hour++}:05`)
      await w.run(pos.SellGiftCard, { uuid: uuid(), registerId: register.id, code: 'HEDIYE-0001', amount: '1000', validTo: w.day(300), payment: { method: 'card', amount: '1000', cardLast4: '4242' } }, 'kasiyer')
    }
    if (offset === -10) {
      await w.at(offset, `${hour}:15`)
      await checkout([['lamba', 1]], (amount) => [{ method: 'gift', amount: '600.00', giftCode: 'HEDIYE-0001' }, ...cash(amount - 600)])
      // Fişle iade, mağaza müdürünün onayıyla
      const detail = await w.ask(pos.GetReceiptDetail, { id: last!.id }, 'magaza')
      const approvalId = await approve('return')
      await w.run(pos.RegisterReturn, { uuid: uuid(), registerId: register.id, receiptId: last!.id, lines: [{ lineId: detail.lines[0]!.id, qty: '1' }], method: 'cash', reason: 'Renk beğenilmedi', approvalId }, 'kasiyer')
    }
    if (offset === -15) await w.run(pos.AddCashMove, { shiftId: shift.id, direction: 'out', amount: '300', reason: 'Kargo ödemesi' }, 'kasiyer')
    await w.at(offset, '20:30')
    const { expectedCash } = await w.ask(pos.GetShiftDetail, { id: shift.id }, 'magaza')
    // Bir gün kasa 85 lira eksik çıkar; sınırın üstünde olduğu için müdür onaylar
    const short = offset === -6 ? 85 : 0
    await w.run(pos.CloseShift, { shiftId: shift.id, countedCash: (Number(expectedCash) - short).toFixed(2), zReportNo: `Z-${String(day + 1).padStart(4, '0')}`, ...(short ? { note: 'Para üstü hatası olabilir', approvalId: await approve('difference') } : {}) }, 'kasiyer')
    await w.work()
    await postShift(shift.id, offset)
  }
  // Bugünün açık vardiyası: iki fiş ve askıda bir sepet
  await w.at(0, '09:00')
  await w.run(pos.OpenShift, { registerId: register.id, openingCash: '1000' }, 'kasiyer')
  await w.at(0, '09:10')
  await checkout([['organizer', 1], ['temizleyici', 1]], cash)
  await checkout([['lamba', 1]], card)
  await w.run(pos.ParkSale, { uuid: uuid(), registerId: register.id, lines: await price([['koltukSiyah', 1]]), note: 'Müşteri ölçü almaya gitti' }, 'kasiyer')
}
