/** Satın alma: talep, teklif toplama, anlaşma, mal kabul, üçlü eşleştirme, iade ve ithalat. */
import * as base from '@atlas/addon-base/contracts'
import * as finance from '@atlas/addon-finance/contracts'
import * as purchase from '@atlas/addon-purchase/contracts'
import * as quality from '@atlas/addon-quality/contracts'
import * as stock from '@atlas/addon-stock/contracts'
import type { Demo } from '../demo.ts'
import { inspect, supplierNcr } from './quality.ts'
import { billPurchase, buy, expenseBill, moveGoods, postBill, settle } from '../trade.ts'

export async function purchaseSetup({ w, partners, catalog: { variants: v, warehouses } }: Demo): Promise<void> {
  await w.at(-121, '11:00')
  const prices: ReadonlyArray<readonly [supplier: string, variant: string, price: string, leadDays: number, preferred: boolean]> = [
    [partners.panel, v.sunta, '1150', 7, true], [partners.hirdavat, v.sunta, '1235', 4, false], [partners.metal, v.ayak, '920', 10, true],
    [partners.hirdavat, v.vida, '65', 3, true], [partners.hirdavat, v.ray, '180', 5, true], [partners.panel, v.kenar, '9', 7, true],
    [partners.koltuk, v.koltukSiyah, '4200', 14, true], [partners.koltuk, v.koltukGri, '4200', 14, true], [partners.aydinlatma, v.lamba, '640', 6, true],
    [partners.boya, v.boya, '240', 4, true], [partners.makine, v.bicak, '2100', 5, true], [partners.makine, v.rulman, '310', 5, true],
  ]
  for (const [supplierId, variantId, unitPrice, leadDays, isPreferred] of prices) await w.run(purchase.CreateSupplierPrice, { supplierId, variantId, unitPrice, leadDays, isPreferred, currencyCode: 'TRY', validFrom: w.day(-121) }, 'satinalma')
  for (const [variantId, minQty, maxQty, route] of [[v.lamba, '20', '80', 'buy'], [v.koltukSiyah, '20', '60', 'buy'], [v.vida, '100', '400', 'buy'], [v.keson, '10', '30', 'manufacture'], [v.rulman, '10', '24', 'buy']] as const)
    await w.run(stock.CreateReorderRule, { variantId, warehouseId: warehouses.main, minQty, maxQty, route, leadDays: 7, active: true })
}

/** Teklif toplama: üç tedarikçi, gerekçeli karar, sipariş, kabul, fatura */
export async function purchaseRfq(d: Demo): Promise<void> {
  const { w, partners, catalog: { variants: v } } = d
  await w.at(-117)
  const request = await w.run(purchase.CreatePurchaseRequisition, { reason: 'Üç aylık levha ihtiyacı', department: 'Üretim', neededBy: w.day(-95), lines: [{ variantId: v.sunta, qty: '240', estimatedPrice: '1150' }] }, 'satinalma')
  await w.act(purchase.SubmitPurchaseRequisition, request, {}, 'satinalma')
  await w.at(-115)
  let rfq = await w.run(purchase.CreateRfq, { supplierIds: [partners.panel, partners.hirdavat, partners.metal], deadline: w.day(-110), termsText: 'Teslim fabrika, 60 gün vade', lines: [{ variantId: v.sunta, qty: '240', estimatedPrice: '1150', requisitionLineIds: [request.lines[0]!.id] }] }, 'satinalma')
  rfq = await w.act(purchase.SendRfq, rfq, {}, 'satinalma')
  await w.at(-111)
  for (const [supplierId, unitPrice, leadDays] of [[partners.panel, '1140', 7], [partners.hirdavat, '1128', 21], [partners.metal, '1210', 10]] as const)
    rfq = await w.run(purchase.SaveBid, { rfqId: rfq.id, supplierId, currencyCode: 'TRY', leadDays, validUntil: w.day(-90), lines: [{ rfqLineId: rfq.lines[0]!.id, unitPrice }] }, 'satinalma')
  await w.at(-109)
  const winner = rfq.bids.find((b) => b.supplierId === partners.panel)!
  rfq = await w.act(purchase.AwardRfq, rfq, { bidId: winner.id, reason: 'En düşük teklif 21 gün teslim istiyor; levha iki hafta içinde gerekli' }, 'satinalma')
  await w.act(purchase.ConfirmPurchaseOrder, await w.ask(purchase.GetPurchaseOrder, { id: rfq.orderId! }), {}, 'satinalma')
  await w.at(-101)
  await receiveGoods(d, rfq.orderId!)
  await w.at(-99)
  await settle(d, 'out', await billPurchase(d, rfq.orderId!), '150000')
}

/** Düzenli malzeme alımları; biri faturada zamlı gelir ve onay bekler */
export async function purchaseRegular(d: Demo): Promise<void> {
  const { w, partners } = d
  const cycle = async (offset: number, supplier: string, lines: Parameters<typeof buy>[2], days: number, inspected = true) => {
    await w.at(offset)
    const order = await buy(d, supplier, lines, { expectedDate: w.day(offset + days) })
    await w.at(offset + days)
    if (inspected) await receiveGoods(d, order.id)
    else await moveGoods(d, 'purchase.order', order.id)
    return order
  }
  const legs = await cycle(-100, partners.metal, [['ayak', 80]], 10, false)
  const [receipt] = await w.ask(stock.ListTransfersBySource, { type: 'purchase.order', id: legs.id })
  await inspect(d, 'stock.transfer', receipt!.id, 6)
  await billPurchase(d, legs.id)
  const fittings = await cycle(-84, partners.hirdavat, [['vida', 300], ['ray', 150]], 4)
  await billPurchase(d, fittings.id)
  const more = await cycle(-55, partners.metal, [['ayak', 60]], 9)
  // Tedarikçi faturada zam yaptı: üçlü eşleştirme farkı açık kalır
  const { invoiceId } = await w.act(purchase.BillPurchaseOrder, await w.ask(purchase.GetPurchaseOrder, { id: more.id }), {}, 'satinalma')
  const bill = await w.ask(finance.GetVendorBill, { id: invoiceId })
  const line = bill.lines[0]!
  await w.act(finance.SaveVendorBillLines, bill, { lines: [{ variantId: line.variantId!, description: line.description, qty: line.qty, uomCode: line.uomCode, unitPrice: '985', taxIds: [d.company.vat20], accountRole: 'goods', source: line.source! }] }, 'finans')
  await postBill(d, invoiceId)
  // Kabul edilmiş, muayenesi ve faturası beklenen sipariş
  await cycle(-19, partners.hirdavat, [['vida', 200], ['ray', 100], ['kenar', 1000, 9.2]], 5, false)
}

/** Mal kabul ve giriş muayenesi */
async function receiveGoods(d: Demo, orderId: string): Promise<void> {
  for (const t of await moveGoods(d, 'purchase.order', orderId)) await inspect(d, 'stock.transfer', t.id)
}

/** Kaynağı bozuk ayakların uygunsuzluğu, tedarikçi faaliyetiyle birlikte */
export async function supplierQuality(d: Demo): Promise<void> {
  await d.w.at(-89, '08:00')
  const ncr = (await d.w.ask(quality.ListNcrs, {})).find((n) => n.sourceType === 'supplier')
  if (!ncr) throw new Error('tedarikçi uygunsuzluğu yok')
  await supplierNcr(d, ncr.id, -89)
}

/** Fiyat anlaşması, eksik teslim ve geciken sipariş */
export async function purchaseAgreement(d: Demo): Promise<void> {
  const { w, partners, catalog: { variants: v } } = d
  await w.at(-95)
  const agreement = await w.run(purchase.CreateAgreement, { supplierId: partners.koltuk, type: 'quantity', validFrom: w.day(-95), validTo: w.day(200), currencyCode: 'TRY', notes: 'Yıllık koltuk anlaşması', lines: [{ variantId: v.koltukSiyah, unitPrice: '3950', qtyCommitted: '200' }, { variantId: v.koltukGri, unitPrice: '3950', qtyCommitted: '80' }] }, 'yonetici')
  await w.act(purchase.ActivateAgreement, agreement, {}, 'yonetici')
  await w.at(-90)
  const { orderId } = await w.run(purchase.CreateOrderFromAgreement, { agreementId: agreement.id, lines: [{ variantId: v.koltukSiyah, qty: '40' }, { variantId: v.koltukGri, qty: '10' }] }, 'satinalma')
  await w.act(purchase.ConfirmPurchaseOrder, await w.ask(purchase.GetPurchaseOrder, { id: orderId }), {}, 'satinalma')
  await w.at(-78)
  await moveGoods(d, 'purchase.order', orderId, 0.6)
  await billPurchase(d, orderId)
  await w.at(-24)
  // Onay sınırının üstünde: genel müdür onaylar, tedarikçi geciktirir
  const big = await buy(d, partners.koltuk, [['koltukSiyah', 160], ['koltukGri', 40]], { expectedDate: w.day(-6) })
  if (big.status !== 'confirmed') {
    await w.at(-23)
    const pending = await w.ask(purchase.GetPurchaseOrder, { id: big.id })
    await approve(d, pending.number)
  }
  // Tedarikçi siparişi aldı ve gün verdi; verdiği gün de geçti
  await w.act(purchase.AcknowledgePurchaseOrder, await w.ask(purchase.GetPurchaseOrder, { id: big.id }), { date: w.day(-3), supplierRef: 'KS-4471', note: 'Kumaş gecikti, üç gün sonra sevk edecekler' }, 'satinalma')
  await w.at(-4)
  // Teyidi süresinde gelmeyen sipariş
  const unanswered = await buy(d, partners.boya, [['boya', 60]], { expectedDate: w.day(3) })
  await w.act(purchase.MarkPurchaseOrderSent, unanswered, {}, 'satinalma')
  await w.at(-1)
  await buy(d, partners.panel, [['sunta', 700]], { expectedDate: w.day(9), notesInternal: 'Fiyat artışından önce stok yapılacak' })
}

async function approve({ w }: Demo, documentNo: string): Promise<void> {
  const request = (await w.ask(base.ListApprovalRequests, { status: 'pending', scope: 'all' }, 'yonetici')).find((r) => r.documentNo === documentNo)
  if (!request) throw new Error(`${documentNo} için bekleyen onay yok`)
  await w.run(base.ApproveRequest, { id: request.id, comment: 'Anlaşma fiyatı uygun' }, 'yonetici')
}

/** Kusurlu mal iadesi ve talep süreci */
export async function purchaseRequests(d: Demo): Promise<void> {
  const { w, partners, catalog: { variants: v } } = d
  await w.at(-41)
  const lamps = await buy(d, partners.aydinlatma, [['lamba', 60]], { expectedDate: w.day(-35) })
  await w.at(-35)
  await moveGoods(d, 'purchase.order', lamps.id)
  await billPurchase(d, lamps.id)
  await w.at(-30)
  const back = await w.run(purchase.CreatePurchaseReturn, { orderId: lamps.id, reason: 'Sekiz lambanın adaptörü çalışmıyor', lines: [{ orderLineId: lamps.lines[0]!.id, qty: '8' }] }, 'satinalma')
  const confirmed = await w.act(purchase.ConfirmPurchaseReturn, back, {}, 'satinalma')
  await moveGoods(d, 'purchase.return', confirmed.id)
  const { invoiceIds } = await w.run(purchase.BillPurchaseReturn, { id: confirmed.id }, 'satinalma')
  for (const id of invoiceIds) await w.act(finance.PostVendorBill, await w.ask(finance.GetVendorBill, { id }), {}, 'finans')
  await w.at(-7)
  const request = async (reason: string, department: string, variantId: string, qty: string, price: string) => {
    const r = await w.run(purchase.CreatePurchaseRequisition, { reason, department, neededBy: w.day(10), lines: [{ variantId, qty, estimatedPrice: price }] }, 'uretim')
    return w.act(purchase.SubmitPurchaseRequisition, r, {}, 'uretim')
  }
  await request('Testere bıçağı yedeği azaldı', 'Bakım', v.bicak, '3', '2100')
  // Onaylanmış ihtiyaçlar "Satın alınacaklar" listesinde birikir
  for (const [reason, department, variantId, qty, price] of [['Kenar bantlama hattı bakımı', 'Bakım', v.rulman, '8', '310'], ['Atölye bıçak değişimi', 'Üretim', v.bicak, '4', '2100'], ['Çekmece montajı için vida', 'Üretim', v.vida, '150', '65']] as const)
    await w.act(purchase.ApprovePurchaseRequisition, await request(reason, department, variantId, qty, price), {}, 'yonetici')
  // Teklifleri gelmiş, kararı bekleyen istek: her kalemin ucuzu başka tedarikçide
  let rfq = await w.run(purchase.CreateRfq, { supplierIds: [partners.hirdavat, partners.panel], deadline: w.day(1), termsText: 'Teslim fabrika', lines: [{ variantId: v.sunta, qty: '80', estimatedPrice: '1150' }, { variantId: v.ray, qty: '120', estimatedPrice: '180' }] }, 'satinalma')
  rfq = await w.act(purchase.SendRfq, rfq, {}, 'satinalma')
  await w.at(-3)
  for (const [supplierId, sunta, ray, leadDays] of [[partners.hirdavat, '1240', '172', 4], [partners.panel, '1165', '189', 7]] as const)
    rfq = await w.run(purchase.SaveBid, { rfqId: rfq.id, supplierId, currencyCode: 'TRY', leadDays, validUntil: w.day(20), lines: [{ rfqLineId: rfq.lines[0]!.id, unitPrice: sunta }, { rfqLineId: rfq.lines[1]!.id, unitPrice: ray }] }, 'satinalma')
  await w.at(-1, '15:00')
  await w.run(purchase.CreatePurchaseRequisition, { reason: 'Mağaza vitrini için lamba', department: 'Mağaza', neededBy: w.day(12), lines: [{ variantId: v.lamba, qty: '12', estimatedPrice: '640' }] }, 'satinalma')
}

/** İthalat: dolar siparişi, navlun ve gümrük masrafının maliyete dağıtılması */
export async function purchaseImport(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-74)
  const order = await buy(d, partners.shenzhen, [['ray', 400, 3.1], ['organizer', 300, 2.4]], { currencyCode: 'USD', incoterm: 'FOB', expectedDate: w.day(-46) })
  await w.at(-45)
  await receiveGoods(d, order.id)
  await billPurchase(d, order.id)
  await w.at(-44)
  const file = await w.run(purchase.CreateImportFile, { title: 'Shenzhen konteyneri, ray ve aksesuar', transportNo: 'DEMO-KONSIMENTO-1', declarationNo: 'DEMO-GB-0001', declarationDate: w.day(-46), arrivalDate: w.day(-45) }, 'satinalma')
  let current = await w.run(purchase.AddImportOrder, { id: file.id, orderId: order.id }, 'satinalma')
  for (const cost of [
    { kind: 'freight', basis: 'value', currencyCode: 'USD', amount: '620', description: 'Deniz navlunu' },
    { kind: 'customs', basis: 'value', currencyCode: 'TRY', amount: '18400', documentNo: 'DEMO-GB-0001' },
    { kind: 'brokerage', basis: 'qty', currencyCode: 'TRY', amount: '6500' },
  ] as const) current = await w.run(purchase.AddImportCost, { id: file.id, ...cost }, 'satinalma')
  await w.act(purchase.AllocateImportFile, current, {}, 'satinalma')
  // Masrafın faturası: 157'ye yazılır, dağıtım fişi oradan malın maliyetine alır
  const landed = (description: string, unitPrice: string, taxIds: string[] = []) => ({ description, qty: '1', unitPrice, taxIds, accountRole: 'landed' as const })
  await expenseBill(d, 'gumruk', '', 0, 'landed', { currencyCode: 'USD', lines: [landed('Deniz navlunu', '620')] })
  await expenseBill(d, 'gumruk', '', 0, 'landed', { lines: [landed('Gümrük vergisi, DEMO-GB-0001', '18400'), landed('Gümrük müşavirliği', '6500', [d.company.vat20])] })
}
