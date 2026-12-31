/** Kasa kurallarının product, stock, finance, edocument, contacts ve base sözleşmelerine bağlanması. edocument isteğe bağlıdır. */
import { AuthorizationError, ConflictError, Money, NotFoundError, UnitPrice, ValidationError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { GetUser, ListTaxes, ResolveTaxes } from '@atlas/addon-base/contracts'
import { FindPartners, GetPartner } from '@atlas/addon-contacts/contracts'
import { CancelRetailEArchive, IssueRetailEArchive } from '@atlas/addon-edocument/contracts'
import {
  CreateCashEntry,
  CreateInvoiceDraft,
  ListBankAccounts,
  ListCashboxes,
  PostCashEntry,
  PostInvoice,
  RegisterPayment,
} from '@atlas/addon-finance/contracts'
import { GetPricelist, GetProduct, GetSellable, ListSaleCatalog, ResolvePrice } from '@atlas/addon-product/contracts'
import { CancelTransferBySource, CreateDeliveryOrder, CreateReceiptOrder } from '@atlas/addon-stock/contracts'
import type { CatalogItemDto } from '../../contracts/index.ts'
import type { Choice, PosServices, RetailDocument, StockOrder } from '../../application/deps.ts'
import { CURRENCY, ZERO, money, text } from '../../domain/money.ts'
import { rateText, shelfPrice } from '../../domain/pricing.ts'

export interface Buses {
  readonly queries: QueryBus
  readonly commands: CommandBus
  ready(module: 'edocument'): boolean
}

type Tax = { readonly id: string; readonly type: string; readonly rate: { readonly numerator: number; readonly denominator: number } }
/** Perakendede satırın tek vergisi KDV'dir: raf fiyatından başka vergi ayrılamaz. */
function vatOf(taxes: readonly Tax[]): Tax | undefined {
  return taxes.length === 1 && taxes[0]!.type === 'vat' ? taxes[0] : undefined
}
const label = (d: { readonly id: string; readonly code: string; readonly name: string }): Choice => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') })
const qtyScale = 1_000n
const scaled = (value: string) => {
  const [whole = '0', fraction = ''] = value.split('.')
  return BigInt(whole) * qtyScale + BigInt(fraction.padEnd(3, '0').slice(0, 3))
}
/** Matrahın miktara düşen payı, ölçek 4 */
const unitNet = (net: string, qty: string) => {
  const n = BigInt(money(net).amount) * 100n * qtyScale
  const q = scaled(qty)
  return UnitPrice.of(Number((n * 2n + q) / (q * 2n)), CURRENCY).toDecimalString()
}

/** Kaynak modülün satırı KDV hariçtir: iskonto öncesi matrah, iskontonun KDV hariç payıyla bulunur. */
function documentLine(l: RetailDocument['lines'][number]) {
  const rate = money(l.discountRate).amount
  const before = rate > 0 && rate < 10_000 ? money(l.net).multiply({ numerator: 10_000, denominator: 10_000 - rate }) : money(l.net)
  const discount = before.subtract(money(l.net))
  return {
    code: l.code,
    name: l.name,
    qty: l.qty,
    uomCode: l.uomCode,
    unitPrice: unitNet(text(before), l.qty),
    net: l.net,
    taxRate: l.taxRate,
    taxAmount: l.tax,
    ...(discount.isZero() ? {} : { discountRate: l.discountRate, discount: text(discount) }),
  }
}

export const posServices = (bus: () => Buses): PosServices => {
  const ask: QueryBus['ask'] = (query, input) => bus().queries.ask(query, input)
  const run: CommandBus['dispatch'] = (command, input, options) => bus().commands.dispatch(command, input, options)
  const order = (o: StockOrder) => ({
    source: o.source,
    warehouseId: o.warehouseId,
    partnerId: o.partnerId,
    date: o.date,
    ...(o.complete ? { complete: true, allowNegative: o.allowNegative } : {}),
    lines: o.lines.map((l) => ({ sourceLineId: l.id, variantId: l.variantId, qty: l.qty, uomCode: l.uomCode, ...(l.lots?.length ? { lots: l.lots } : {}) })),
  })
  const source = (receiptId: string) => ({ module: 'pos', type: 'receipt', id: receiptId })
  return {
    async price({ variantId, uomCode, qty }, pricelistId, date) {
      const [product, sellable, price] = await Promise.all([
        ask(GetProduct, { variantId }),
        ask(GetSellable, { variantId, date }),
        ask(ResolvePrice, { variantId, qty, uom: uomCode, date, pricelistId }),
      ])
      if (!sellable.sellable) throw new ValidationError(`${product.name}: ${sellable.reason}`)
      if (!price.found) throw new ValidationError(__('{name}: mağazanın fiyat listesinde fiyatı yok.', { name: product.name }))
      const vat = vatOf(await ask(ResolveTaxes, { taxIds: sellable.saleTaxIds, date, direction: 'sale' }))
      if (!vat) throw new ValidationError(__('{name}: kasada satılan ürünün satış vergisi tek bir KDV olmalı; ürünün vergi grubunu düzeltin.', { name: product.name }))
      const taxRate = rateText(vat.rate)
      return { variantId, code: product.code, name: product.name, tracked: product.tracking !== 'none', uomCode, unitPrice: shelfPrice(price.price, price.includesTax, taxRate), taxId: vat.id, taxRate }
    },
    async catalog(pricelistId, date) {
      const [items, taxes] = await Promise.all([ask(ListSaleCatalog, { pricelistId, date }), ask(ListTaxes, { includeInactive: true })])
      const byId = new Map(taxes.map((t) => [t.id, t]))
      // Oranı değişen vergi, belge tarihindeki sürümüne çevrilir.
      const ids = [...new Set(items.flatMap((i) => i.saleTaxIds))]
      const current = new Map(await Promise.all(ids.map(async (id) => [id, (await ask(ResolveTaxes, { taxIds: [id], date, direction: 'sale' }))[0]] as const)))
      return items.flatMap((i): CatalogItemDto[] => {
        const vat = vatOf(i.saleTaxIds.flatMap((id) => current.get(id) ?? byId.get(id) ?? []))
        if (!vat) return []
        const taxRate = rateText(vat.rate)
        return [
          {
            variantId: i.variantId,
            code: i.code,
            name: i.name,
            category: i.category,
            tracked: i.tracking !== 'none',
            saleUomCode: i.saleUomCode,
            prices: i.prices.map((p) => ({ uomCode: p.uomCode, price: shelfPrice(p.price, i.includesTax, taxRate) })),
            taxRate,
            barcodes: i.barcodes,
          },
        ]
      })
    },
    pricelistCurrency: async (id) => (await ask(GetPricelist, { id })).currencyCode,
    findPartners: async (search) => (await ask(FindPartners, { text: search, role: 'customer', limit: 20 })).map(label),
    partnerName: async (id) =>
      ask(GetPartner, { id }).then(
        (p) => p.name,
        (error: unknown) => {
          if (error instanceof AuthorizationError || error instanceof NotFoundError) return ''
          throw error
        }
      ),
    userName: async (id) => (await ask(GetUser, { id })).name,
    async deliver(o) {
      const { transfer } = await run(CreateDeliveryOrder, order(o))
      return new Map((transfer?.lines ?? []).map((l) => [l.sourceLineId, l.lots]))
    },
    async takeBack(o) {
      await run(CreateReceiptOrder, { ...order(o), kind: 'return_in' })
    },
    async undoDelivery(o) {
      const { cancelled } = await run(CancelTransferBySource, { source: o.source })
      if (!cancelled) await run(CreateReceiptOrder, { ...order(o), kind: 'return_in' })
    },
    earchive() {
      if (!bus().ready('edocument')) return undefined
      return {
        async issue(d) {
          const document = await run(IssueRetailEArchive, {
            source: source(d.receiptId),
            partnerId: d.partnerId,
            issueDate: d.date,
            ...(d.buyer ? { buyer: d.buyer } : {}),
            lines: d.lines.map(documentLine),
            notes: `Perakende fişi ${d.number}`,
          })
          return document.documentNo
        },
        async cancel(receiptId, reason) {
          await run(CancelRetailEArchive, { source: source(receiptId), reason })
        },
      }
    },
    cashboxes: async () => (await ask(ListCashboxes, {})).filter((c) => c.isActive && c.currencyCode === CURRENCY).map(label),
    cardAccounts: async () => (await ask(ListBankAccounts, {})).filter((a) => a.isActive && a.type === 'pos' && a.currencyCode === CURRENCY).map(label),
    async invoice(i, post) {
      const ref = { module: 'pos', type: 'pos.shift', id: i.shiftId }
      const draft = await run(CreateInvoiceDraft, {
        partnerId: i.partnerId,
        invoiceDate: i.date,
        currencyCode: CURRENCY,
        source: ref,
        idempotencyKey: `pos-shift:${i.shiftId}:${i.isReturn ? 'return' : 'sale'}`,
        // Satışlar fişte ya da e-Arşiv'de belgelendi; toplu fatura ikinci kez e-belge olmaz (iş kuralı 7).
        edocumentPolicy: 'skip',
        isReturn: i.isReturn,
        // Şirket carisinden dönen mal belge numarası ister; toplu iadenin belgesi vardiyanın kendisidir.
        ...(i.isReturn ? { supplierInvoiceNo: i.number } : {}),
        notes: `${i.number} vardiyasının perakende ${i.isReturn ? __('iadeleri') : __('satışları')}`,
        lines: i.lines.map((l) => ({ description: l.description, qty: '1', unitPrice: l.net, taxIds: [l.taxId] })),
      })
      const expected = i.lines.reduce((s, l) => s.add(money(l.net)), ZERO)
      if (!expected.equals(Money.parse(draft.totals.subtotal, CURRENCY))) throw new ConflictError(__('Toplu fatura taslağının matrahı vardiya toplamını tutmuyor.'))
      if (post && draft.status === 'draft') await run(PostInvoice, { id: draft.id, version: draft.version })
      return draft.id
    },
    async payment({ partnerId, shiftId, number, cashboxId, bankAccountId, ...move }) {
      await run(RegisterPayment, {
        ...move,
        partnerId,
        ...(cashboxId ? { cashboxId } : { bankAccountId: bankAccountId! }),
        reference: number,
        source: { module: 'pos', type: 'pos.shift', id: shiftId },
        idempotencyKey: `pos-shift:${shiftId}:${cashboxId ? 'cash' : 'card'}`,
      })
    },
    async cashEntry({ direction, amount, date, cashboxId, description, purpose }) {
      const entry = await run(CreateCashEntry, { type: direction, date, cashboxId: cashboxId!, amount, description, ...(purpose ? { purpose } : {}) })
      await run(PostCashEntry, { id: entry.id, version: entry.version })
    },
  }
}
