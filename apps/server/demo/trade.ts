/** Senaryoların ortak ticaret adımları: sipariş, sevk, mal kabul, fatura, tahsilat, ödeme. */
import * as finance from '@atlas/addon-finance/contracts'
import * as purchase from '@atlas/addon-purchase/contracts'
import * as sales from '@atlas/addon-sales/contracts'
import * as stock from '@atlas/addon-stock/contracts'
import type { Demo } from './demo.ts'
import type { ProductKey } from './setup/catalog.ts'
import { demoTckn } from './setup/identifiers.ts'
import type { SupplierKey } from './setup/partners.ts'

export type Line = readonly [product: ProductKey, qty: number, unitPrice?: number]

export const saleLines = ({ catalog }: Demo, lines: readonly Line[]) =>
  lines.map(([key, qty, unitPrice]) => ({ variantId: catalog.variants[key], qty: String(qty), ...(unitPrice === undefined ? {} : { unitPrice: String(unitPrice) }) }))

/** Temsilci siparişi açar, satış yöneticisi onaylar. */
export async function sell(d: Demo, customerId: string, lines: readonly Line[], more: Partial<sales.SalesOrderInput> = {}) {
  const order = await d.w.run(sales.CreateSalesOrder, { customerId, documentDate: d.w.day(d.w.time.nowOffset), lines: saleLines(d, lines), ...more }, 'temsilci')
  return d.w.act(sales.ConfirmSalesOrder, order, {}, 'satis')
}

/** Depodan çıkan malı şirketin aracı götürür; e-İrsaliye bu plaka ve sürücüyle düzenlenir. */
const OWN_VEHICLE = { vehiclePlate: '34 DMO 101', driverName: 'Veli Doğan', driverNationalId: demoTckn(218) }

/** Çıkışta aracı ve sürücüyü yazar, hareketi doğrular. */
export async function ship({ w }: Demo, t: stock.TransferDto, lines?: readonly stock.ValidateLineInput[]) {
  if (t.type === 'delivery' || t.type === 'return_out') await w.act(stock.UpdateTransport, t, OWN_VEHICLE, 'depo')
  await w.run(stock.ValidateTransfer, { id: t.id, ...(lines ? { lines } : {}) }, 'depo')
}

/** Belgenin açık stok hareketlerini doğrular. `share` verilirse o oranda (0,5 = yarısı) sevk ya da kabul edilir, kalanı yeni harekette bekler. */
export async function moveGoods(d: Demo, type: 'sales.order' | 'purchase.order' | 'sales.return' | 'purchase.return', id: string, share = 1, lots: Readonly<Record<string, { code: string; expiryDate: string }>> = {}) {
  const open = (await d.w.ask(stock.ListTransfersBySource, { type, id })).filter((t) => t.status !== 'done' && t.status !== 'cancelled')
  if (!open.length) throw new Error(`${type} ${id}: bekleyen stok hareketi yok`)
  for (const t of open) {
    const lines = t.lines.map((l) => {
      const qtyDone = String(Math.max(1, Math.floor(Number(l.qtyDemand) * share)))
      const lot = lots[l.variantId]
      return { lineId: l.id, qtyDone, ...(lot ? { lots: [{ ...lot, qty: qtyDone }] } : {}) }
    })
    await ship(d, t, share < 1 || lines.some((l) => 'lots' in l) ? lines : undefined)
  }
  return open
}

export async function postInvoice({ w }: Demo, id: string) {
  const posted = await w.act(finance.PostInvoice, await w.ask(finance.GetInvoice, { id }), {}, 'finans')
  await w.work()
  return posted
}

/** Teslim edilen miktarı faturalar ve kesinleştirir. */
export async function invoiceSale(d: Demo, orderId: string) {
  const { invoiceId } = await d.w.act(sales.InvoiceSalesOrder, await d.w.ask(sales.GetSalesOrder, { id: orderId }), {}, 'satis')
  return postInvoice(d, invoiceId)
}

type Method = Pick<finance.PaymentInput, 'method' | 'cashboxId' | 'bankAccountId'>
export async function settle(d: Demo, direction: 'in' | 'out', invoice: finance.InvoiceDetailDto, amount?: string, method?: Method) {
  const total = amount ?? invoice.totals.payable
  return d.w.run(finance.RegisterPayment, {
    direction,
    partnerId: invoice.partnerId,
    amount: total,
    method: 'bank',
    bankAccountId: d.company.bank,
    ...method,
    allocations: [{ invoiceId: invoice.id, amount: total }],
  }, 'finans')
}

/** Faturanın kalanını kapatır; çek ya da ödeme listesi borcu önceden kapatmışsa bir şey yapmaz. */
export async function settleRest(d: Demo, direction: 'in' | 'out', id: string) {
  const invoice = direction === 'in' ? await d.w.ask(finance.GetInvoice, { id }) : await d.w.ask(finance.GetVendorBill, { id })
  if (Number(invoice.residual) > 0) await settle(d, direction, invoice, invoice.residual!)
}

export async function buy(d: Demo, supplierId: string, lines: readonly Line[], more: Partial<purchase.PurchaseOrderInput> = {}) {
  const order = await d.w.run(purchase.CreatePurchaseOrder, { supplierId, orderDate: d.w.day(d.w.time.nowOffset), lines: saleLines(d, lines), ...more }, 'satinalma')
  return d.w.act(purchase.ConfirmPurchaseOrder, order, {}, 'satinalma')
}

let billNo = 0
export async function postBill({ w }: Demo, id: string, supplierInvoiceNo = `TDR${String(w.day()).slice(0, 4)}${String(++billNo).padStart(9, '0')}`) {
  const bill = await w.ask(finance.GetVendorBill, { id })
  const numbered = await w.act(finance.UpdateVendorBill, bill, { partnerId: bill.partnerId, supplierInvoiceNo, invoiceDate: bill.invoiceDate, ...(bill.paymentTermId ? { paymentTermId: bill.paymentTermId } : {}), currencyCode: bill.currencyCode }, 'finans')
  return w.act(finance.PostVendorBill, numbered, {}, 'finans')
}

/** Kabul edilen miktarın satıcı faturasını açar ve kesinleştirir. */
export async function billPurchase(d: Demo, orderId: string) {
  const { invoiceId } = await d.w.act(purchase.BillPurchaseOrder, await d.w.ask(purchase.GetPurchaseOrder, { id: orderId }), {}, 'satinalma')
  return postBill(d, invoiceId)
}

/** Hizmet ve gider faturası (kira, elektrik, bakım). */
export async function expenseBill(d: Demo, supplier: SupplierKey, description: string, amount: number, role: 'expense' | 'service' | 'asset' = 'expense', more: Partial<finance.InvoiceInput> = {}) {
  const bill = await d.w.run(finance.CreateVendorBill, {
    partnerId: d.partners[supplier],
    invoiceDate: d.w.day(d.w.time.nowOffset),
    lines: [{ description, qty: '1', unitPrice: String(amount), taxIds: [d.company.vat20], accountRole: role }],
    ...more,
  }, 'finans')
  return postBill(d, bill.id)
}
