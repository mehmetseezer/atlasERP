/** Satış: her müşteri tekliften tahsilata zincirin başka bir hâlini gösterir. */
import * as base from '@atlas/addon-base/contracts'
import * as contacts from '@atlas/addon-contacts/contracts'
import * as finance from '@atlas/addon-finance/contracts'
import * as sales from '@atlas/addon-sales/contracts'
import type { Demo } from '../demo.ts'
import { invoiceSale, moveGoods, postInvoice, saleLines, sell, settle } from '../trade.ts'

/** Ayarlar, bayi koşulları, ekip, hedef ve nedenler */
export async function salesSetup({ w, partners, catalog }: Demo): Promise<void> {
  await w.at(-121)
  const settings = await w.ask(sales.GetSalesSettings, {})
  await w.run(sales.UpdateSalesSettings, { ...settings, creditCheck: 'block', showMargin: true })
  await w.run(sales.SaveCustomerTerms, { customerId: partners.anka, pricelistId: catalog.lists.dealer, maxDiscount: '10', notes: 'Bayi sözleşmesi, yıllık ciro primi ayrıca' })
  await w.run(sales.SaveCustomerTerms, { customerId: partners.nordwind, pricelistId: catalog.lists.export })
  await w.run(sales.CreateDiscountAgreement, {
    code: 'KAMP-KOLTUK', name: 'On koltuk ve üzeri %5', customerScope: 'all', productScope: 'category', categoryId: catalog.categories.TICARI, percent: '5', minQty: '10', validFrom: w.day(-121), validTo: w.day(120), stackable: false, active: true,
  })
  for (const [code, name] of [['FIYAT', 'Fiyat yüksek bulundu'], ['TERMIN', 'Teslim süresi uzun'], ['RAKIP', 'Rakip tercih edildi']] as const) await w.run(sales.SaveLostReason, { code, name, isActive: true })
  for (const [code, name] of [['HASARLI', 'Hasarlı teslim'], ['YANLIS', 'Yanlış ürün'], ['FAZLA', 'İhtiyaç fazlası']] as const) await w.run(sales.SaveReturnReason, { code, name, isActive: true })
  const team = await w.run(sales.CreateTeam, { code: 'KURUMSAL', name: 'Kurumsal satış', leaderId: w.user('satis'), active: true, lines: [{ userId: w.user('satis') }, { userId: w.user('temsilci') }] })
  const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, revenue: String(900_000 + i * 25_000) }))
  for (const year of new Set([w.day(-121), w.day()].map((x) => Number(x.slice(0, 4))))) {
    await w.run(sales.CreateTarget, { scope: 'team', teamId: team.id, year, lines: months })
    await w.run(sales.CreateTarget, { scope: 'user', userId: w.user('temsilci'), year, lines: months.map((m) => ({ ...m, revenue: String(Number(m.revenue) * 0.6) })) })
  }
  const admin = w.user('yonetici')
  await w.run(base.CreateApprovalRule, { name: 'İskonto onayı', documentType: 'sales.order-discount', priority: 10, isActive: true, steps: [{ approverType: 'user', approverId: admin }] })
  await w.run(base.CreateApprovalRule, { name: '900.000 TL üstü satın alma', documentType: 'purchase.order', priority: 10, minAmount: '900000', currency: 'TRY', isActive: true, steps: [{ approverType: 'user', approverId: admin }] })
}

/** Baştan sona sorunsuz satış: teklif, revizyon, sipariş, sevk, fatura, tahsilat */
export async function saleComplete(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-88)
  let quote = await w.run(sales.CreateQuotation, { customerId: partners.delta, documentDate: w.day(-88), validUntil: w.day(-58), lines: [...saleLines(d, [['masa', 24], ['koltukSiyah', 24]]), { ...saleLines(d, [['lamba', 24]])[0]!, isOptional: true }], notesCustomer: 'Teslim süresi sipariş onayından sonra 10 iş günüdür.' }, 'temsilci')
  quote = await w.act(sales.SendQuotation, quote, {}, 'temsilci')
  await w.at(-85)
  quote = await w.act(sales.ReviseQuotation, quote, {}, 'temsilci')
  quote = await w.act(sales.SaveQuotationLines, quote, { lines: [...saleLines(d, [['masa', 24], ['koltukSiyah', 24], ['keson', 12]]), ...saleLines(d, [['kurulum', 16]])] }, 'temsilci')
  quote = await w.act(sales.SendQuotation, quote, {}, 'temsilci')
  await w.at(-82)
  const { orderId } = await w.act(sales.ConfirmQuotation, quote, { customerPoNo: 'DLT-2026-118', requestedDate: w.day(-74) }, 'temsilci')
  await w.act(sales.ConfirmSalesOrder, await w.ask(sales.GetSalesOrder, { id: orderId }), {}, 'satis')
  await w.at(-76)
  await moveGoods(d, 'sales.order', orderId)
  await w.at(-75)
  const invoice = await invoiceSale(d, orderId)
  await w.at(-44)
  await settle(d, 'in', invoice)
}

/** Parçalı sevk, parçalı fatura; kalan stok bekler */
export async function salePartial(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-58)
  const order = await sell(d, partners.marmara, [['dolap', 12], ['masa', 8]], { customerPoNo: 'MRL-2417', requestedDate: w.day(-40) })
  await w.at(-50)
  await moveGoods(d, 'sales.order', order.id, 0.5)
  await w.at(-49)
  const invoice = await invoiceSale(d, order.id)
  await w.at(-48)
  await w.act(sales.SetOrderPromiseDate, await w.ask(sales.GetSalesOrder, { id: order.id }), { date: w.day(-5), note: 'Kalan dolaplar ikinci partiyle gelecek, müşteri bilgilendirildi' }, 'satis')
  await w.at(-47)
  await settle(d, 'in', invoice, (Number(invoice.totals.payable) * 0.4).toFixed(2))
}

/** Hasarlı teslim: iade, iade faturası, kalanın tahsilatı */
export async function saleReturned(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-43)
  const order = await sell(d, partners.ege, [['koltukGri', 14], ['lamba', 14]])
  await w.at(-39)
  await moveGoods(d, 'sales.order', order.id)
  const invoice = await invoiceSale(d, order.id)
  await w.at(-33)
  const reason = (await w.ask(sales.ListReturnReasons, {})).find((r) => r.code === 'HASARLI')!
  const chair = order.lines.find((l) => l.variantId === d.catalog.variants.koltukGri)!
  const back = await w.run(sales.CreateSalesReturn, { orderId: order.id, reasonId: reason.id, refundMethod: 'credit_note', notes: 'Taşımada kolçak kırılmış, fotoğraflar destek kaydında', lines: [{ orderLineId: chair.id, qty: '2', condition: 'damaged' }] }, 'satis')
  const confirmed = await w.act(sales.ConfirmSalesReturn, back, {}, 'satis')
  await moveGoods(d, 'sales.return', confirmed.id)
  const { invoiceIds } = await w.run(sales.InvoiceSalesReturn, { id: confirmed.id }, 'satis')
  for (const id of invoiceIds) {
    // İade faturasını müşteri keser; kesinleşmesi için onun numarası girilir
    const credit = await w.ask(finance.GetInvoice, { id })
    await w.act(finance.UpdateInvoice, credit, { partnerId: credit.partnerId, invoiceDate: credit.invoiceDate, currencyCode: credit.currencyCode, supplierInvoiceNo: `EGE${credit.invoiceDate.slice(0, 4)}000000118` }, 'finans')
    await postInvoice(d, id)
  }
  await w.at(-12)
  await settle(d, 'in', invoice, '80000')
}

/** Vadesi geçen müşteri: izlemeye alınır, yeni siparişi kredi limitinde bekler */
export async function saleOverdue(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-79)
  const order = await sell(d, partners.akdeniz, [['toplanti', 3], ['koltukSiyah', 12]])
  await w.at(-72)
  await moveGoods(d, 'sales.order', order.id)
  await w.at(-71)
  await invoiceSale(d, order.id)
  await w.at(-20)
  await w.run(contacts.SetPartnerRiskStatus, { id: partners.akdeniz, status: 'watch', reason: 'Fatura 11 gündür gecikti, ödeme planı istendi' })
  await w.at(-4)
  await sell(d, partners.akdeniz, [['dolap', 10], ['keson', 10]], { notesInternal: 'Limit aşımı: yönetici kararı bekliyor' })
}

/** Bayi: kendi fiyat listesi, senetle ödeme, sevk bekleyen ikinci sipariş */
export async function saleDealer(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-63)
  const first = await sell(d, partners.anka, [['masa', 10], ['keson', 10], ['organizer', 40]])
  await w.at(-57)
  await moveGoods(d, 'sales.order', first.id)
  await invoiceSale(d, first.id)
  await w.at(-5)
  // İskonto bayi üst sınırını aşar: genel müdürün onayına düşer
  const [desk, chair] = saleLines(d, [['masa', 6], ['koltukSiyah', 6]])
  const draft = await w.run(sales.CreateSalesOrder, { customerId: partners.anka, documentDate: w.day(-5), lines: [{ ...desk!, discount1: '18' }, chair!] }, 'temsilci')
  await w.act(sales.ConfirmSalesOrder, draft, {}, 'satis')
  await w.at(-2)
  await sell(d, partners.anka, [['keson', 6], ['organizer', 20]], { requestedDate: w.day(3), notesInternal: 'Haftalık bayi sevkiyatına eklenecek' })
}

/** Kaybedilen, yanıt bekleyen ve süresi dolan teklifler; taslak sipariş */
export async function quotations(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-52)
  let lost = await w.run(sales.CreateQuotation, { customerId: partners.bilim, documentDate: w.day(-52), validUntil: w.day(-22), lines: saleLines(d, [['dolap', 30], ['masa', 40]]) }, 'temsilci')
  lost = await w.act(sales.SendQuotation, lost, {}, 'temsilci')
  await w.at(-37)
  const reason = (await w.ask(sales.ListLostReasons, {})).find((r) => r.code === 'FIYAT')!
  await w.act(sales.MarkQuotationLost, lost, { reasonId: reason.id, note: 'Bütçe ikinci döneme ertelendi, kısmi teklif istediler' }, 'temsilci')
  await w.at(-34)
  const expired = await w.run(sales.CreateQuotation, { customerId: partners.marmara, documentDate: w.day(-34), validUntil: w.day(-4), lines: saleLines(d, [['toplanti', 2]]) }, 'temsilci')
  await w.act(sales.SendQuotation, expired, {}, 'temsilci')
  await w.at(-10)
  const expiring = await w.run(sales.CreateQuotation, { customerId: partners.ege, documentDate: w.day(-10), validUntil: w.day(2), lines: saleLines(d, [['lamba', 20], ['organizer', 20]]) }, 'temsilci')
  await w.act(sales.SendQuotation, expiring, {}, 'temsilci')
  await w.at(-6)
  const waiting = await w.run(sales.CreateQuotation, { customerId: partners.bilim, documentDate: w.day(-6), validUntil: w.day(24), lines: [{ type: 'section', description: 'Öğretmenler odası' }, ...saleLines(d, [['masa', 12], ['koltukGri', 12]]), { type: 'section', description: 'Hizmetler' }, ...saleLines(d, [['tasarim', 8], ['kurulum', 10]])] }, 'temsilci')
  const sent = await w.act(sales.SendQuotation, waiting, {}, 'temsilci')
  await w.at(-3)
  await w.act(sales.PlanQuotationFollowUp, sent, { date: w.day(), note: 'Satın alma müdürü teklifi yönetime sundu, bugün dönüş yapacaklar' }, 'temsilci')
  await w.at(0, '09:20')
  await w.run(sales.CreateSalesOrder, { customerId: partners.ege, documentDate: w.day(), lines: saleLines(d, [['lamba', 10]]) }, 'temsilci')
}

/** Bugünün işleri: onay bekleyen sipariş ve sevk edilip faturalanmamış sipariş */
export async function saleInProgress(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-9)
  const delivered = await sell(d, partners.delta, [['organizer', 12], ['lamba', 6]], { customerPoNo: 'DLT-2026-164', requestedDate: w.day(-3) })
  await w.at(-3)
  await moveGoods(d, 'sales.order', delivered.id)
  await w.at(-1)
  const draft = await w.run(sales.CreateSalesOrder, { customerId: partners.delta, documentDate: w.day(-1), requestedDate: w.day(6), customerPoNo: 'DLT-2026-171', lines: saleLines(d, [['koltukSiyah', 8], ['masa', 4]]) }, 'temsilci')
  await w.act(sales.SubmitSalesOrder, draft, {}, 'temsilci')
}

/** İhracat: euro fiyat listesi, KDV istisnası, kur farkı */
export async function saleExport(d: Demo): Promise<void> {
  const { w, partners, company } = d
  await w.at(-48)
  const order = await sell(d, partners.nordwind, [['keson', 14], ['organizer', 30]], { currencyCode: 'EUR', incoterm: 'FCA' })
  await w.at(-42)
  await moveGoods(d, 'sales.order', order.id)
  const invoice = await invoiceSale(d, order.id)
  await w.at(-8)
  await settle(d, 'in', invoice, undefined, { method: 'bank', bankAccountId: company.euroBank })
}
