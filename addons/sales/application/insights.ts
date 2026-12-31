/** Belgenin çevresi (ADR-0070): müşterinin durumu, satırların stoğu ve son fiyatı, siparişten doğan belgeler, faturalanacaklar. */
import { AuthorizationError, Money, NotFoundError, Quantity, UnitPrice, convertMoney, divideRounded, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetCustomerCard,
  GetLineInsights,
  GetOrderDocuments,
  ListBillableOrders,
  type BillableOrdersDto,
  type CustomerCardDto,
  type LineInsightDto,
  type OrderDocumentsDto,
} from '../contracts/index.ts'
import { qty } from '../domain/fulfilment.ts'
import { chainDiscount, parsePercent } from '../domain/sales.ts'
import { LOCAL_CURRENCY, O_READ, type SalesDeps } from './deps.ts'
import { assertVisible, customerNames, documentRule, today } from './documents.ts'
import { creditLimitLocal, openOrderExposure } from './fulfilment.ts'
import { invoiceableLines, isOpen } from './invoicing.ts'
import { linesByOrder, visibleOrders } from './reports.ts'
import type { LineRow, OrderLineRow, OrderRow } from './rows.ts'
import { loadSettings } from './setup.ts'

const money = (t: string) => Money.parse(t || '0', LOCAL_CURRENCY)

/** Stok miktarının sondaki sıfırları yazılmaz: "66.000" → "66" */
const plain = (quantity: string) => (quantity.includes('.') ? quantity.replace(/\.?0+$/, '') : quantity)

/** İskonto düşülmüş birim fiyat */
function netUnitPrice(l: LineRow, currency: string): string {
  const cut = chainDiscount([l.discount1, l.discount2, l.discount3].map((d) => parsePercent(d)).filter((d) => d !== undefined))
  const price = BigInt(UnitPrice.parse(l.unit_price, currency).value)
  return UnitPrice.of(Number(divideRounded(price * BigInt(cut.denominator - cut.numerator), BigInt(cut.denominator), 'half-up')), currency).toDecimalString()
}

/** Satırın faturalanacak miktarına düşen toplam (KDV dahil) */
function shareOf(line: OrderLineRow, billable: string, currency: string): Money {
  const total = BigInt(Money.parse(line.line_total, currency).amount)
  return Money.of(Number(divideRounded(total * BigInt(qty(billable).value), BigInt(qty(line.qty).value), 'half-up')), currency)
}

async function visibleOrder(deps: SalesDeps, ctx: HandlerContext | Omit<HandlerContext, 'publish'>, id: string): Promise<OrderRow> {
  const row = await deps.t.orders.findOne({ id })
  if (!row) throw new NotFoundError(__('Sipariş bulunamadı.'))
  return assertVisible(ctx, deps.t, row, __('sipariş'))
}

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  return { r, id }
}

export function insightQueryHandlers(deps: SalesDeps) {
  const card: QueryHandlerRegistration<{ customerId: string; excludeOrderId?: string }, CustomerCardDto> = {
    query: GetCustomerCard,
    access: O_READ,
    async handle({ customerId, excludeOrderId }, ctx) {
      const customer = await deps.partners.get(customerId)
      if (!customer) throw new NotFoundError(__('Müşteri bulunamadı.'))
      const settings = await loadSettings(deps)
      const [open, balance, recent] = await Promise.all([
        openOrderExposure(deps, customerId, excludeOrderId),
        deps.finance.balanceSummary(customerId),
        deps.t.orders.select({
          where: { customer_id: customerId, status: { in: ['confirmed', 'done'] } },
          anyOf: [await documentRule(ctx, deps.t)],
          orderBy: [
            ['document_date', 'desc'],
            ['number', 'desc'],
          ],
          limit: 4,
        }),
      ])
      let limit: Money | null = null
      if (settings.credit_check !== 'off')
        try {
          limit = await creditLimitLocal(deps, { document_date: today(ctx) }, customer.creditLimit, customer.creditLimitCurrency)
        } catch {
          // Kur yoksa limit çevrilemez; onay adımı nedenini söyler.
        }
      const used = balance ? open.amount.add(money(balance.exposure)) : open.amount
      return {
        customerId,
        riskStatus: customer.riskStatus,
        creditLimit: limit?.toDecimalString() ?? null,
        balance: balance?.exposure ?? null,
        overdue: balance?.overdue ?? null,
        openOrders: open.amount.toDecimalString(),
        available: limit?.subtract(used).toDecimalString() ?? null,
        recentOrders: recent
          .filter((o) => o.id !== excludeOrderId)
          .slice(0, 3)
          .map((o) => ({ id: o.id, number: o.number, date: o.document_date, total: o.total, currencyCode: o.currency_code, status: o.status })),
      }
    },
  }

  const lines: QueryHandlerRegistration<{ kind: 'quotation' | 'order'; id: string }, LineInsightDto[]> = {
    query: GetLineInsights,
    access: O_READ,
    validate(input) {
      const { r, id } = readId(input)
      const kind = r.text('kind', { required: true, pattern: /^(quotation|order)$/ })
      r.done()
      return { kind: kind as 'quotation' | 'order', id }
    },
    async handle({ kind, id }, ctx) {
      const isOrder = kind === 'order'
      if (!isOrder && !(await ctx.can('sales.quotation.read'))) throw new AuthorizationError(__('Teklifleri görüntüleme yetkiniz yok.'))
      const header = await (isOrder ? deps.t.orders : deps.t.quotations).findOne({ id })
      if (!header) throw new NotFoundError(isOrder ? __('Sipariş bulunamadı.') : __('Teklif bulunamadı.'))
      await assertVisible(ctx, deps.t, header, isOrder ? __('sipariş') : __('teklif'))
      const products: LineRow[] = (await (isOrder ? deps.t.orderLines : deps.t.quotationLines).find({ document_id: id, type: 'product' }, { orderBy: [['sequence', 'asc']] }))
      const variantIds = [...new Set(products.flatMap((l) => (l.variant_id ? [l.variant_id] : [])))]
      const sold = await deps.t.orders.select({
        where: { customer_id: header.customer_id, currency_code: header.currency_code, status: { in: ['confirmed', 'done'] } },
        anyOf: [await documentRule(ctx, deps.t)],
        orderBy: [
          ['document_date', 'desc'],
          ['number', 'desc'],
        ],
      })
      const past = new Map(sold.filter((o) => o.id !== id).map((o, rank) => [o.id, { o, rank }]))
      const history = past.size && variantIds.length ? (await deps.t.orderLines.select({ where: { variant_id: { in: variantIds }, type: 'product' } })).filter((l) => past.has(l.document_id)) : []
      const warehouseId = isOrder ? (header as OrderRow).warehouse_id : null
      // Aynı ürün birkaç satırdaysa serbest stok hepsine birden yetmelidir.
      const needed = Map.groupBy(products.filter((l) => !l.is_optional), (l) => `${l.variant_id}:${l.uom_code}`)
      const stock = new Map<string, Awaited<ReturnType<SalesDeps['stock']['availability']>>>()
      if (deps.modules.has('stock'))
        for (const l of products) {
          const key = `${l.variant_id}:${l.uom_code}`
          if (!stock.has(key)) stock.set(key, await deps.stock.availability({ variantId: l.variant_id!, uomCode: l.uom_code ?? '', warehouseId }))
        }
      return products.map((l) => {
        const key = `${l.variant_id}:${l.uom_code}`
        const s = stock.get(key)
        const want = (needed.get(key) ?? [l]).reduce((sum, x) => sum + qty(x.qty).value, 0)
        const last = history
          .filter((h) => h.variant_id === l.variant_id && h.uom_code === l.uom_code)
          .sort((a, b) => past.get(a.document_id)!.rank - past.get(b.document_id)!.rank)[0]
        const from = last && past.get(last.document_id)!.o
        return {
          lineId: l.id,
          available: s ? plain(s.available) : null,
          incoming: s ? plain(s.incoming) : null,
          short: !!s && Quantity.parse(s.available, 'qty', 3).value < want,
          last: from ? { unitPrice: netUnitPrice(last, header.currency_code), date: from.document_date, number: from.number } : null,
        }
      })
    },
  }

  const documents: QueryHandlerRegistration<{ id: string }, OrderDocumentsDto> = {
    query: GetOrderDocuments,
    access: O_READ,
    validate(input) {
      const { r, id } = readId(input)
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const o = await visibleOrder(deps, ctx, id)
      const [deliveries, invoices, returns] = await Promise.all([
        deps.modules.has('stock') ? deps.stock.deliveries(o.id) : undefined,
        deps.finance.orderInvoices(o.id),
        (await ctx.can('sales.return.read')) ? deps.t.returns.find({ order_id: o.id }, { orderBy: [['created_at', 'asc']] }) : [],
      ])
      return {
        deliveries: deliveries ?? null,
        invoices,
        returns: returns.map((r) => ({ id: r.id, number: r.number, status: r.status, date: r.return_date })),
      }
    },
  }

  const billable: QueryHandlerRegistration<Record<string, never>, BillableOrdersDto> = {
    query: ListBillableOrders,
    access: O_READ,
    async handle(_input, ctx) {
      const orders = (await visibleOrders(deps, ctx)).filter((o) => o.status === 'confirmed' || o.status === 'done')
      const [byOrder, names, seesInvoices, creates] = await Promise.all([
        linesByOrder(deps, new Set(orders.map((o) => o.id))),
        customerNames(deps),
        ctx.can('finance.invoice.read'),
        ctx.can('finance.invoice.create'),
      ])
      const withFinance = deps.modules.has('finance') && seesInvoices
      const rows: Array<BillableOrdersDto['rows'][number]> = []
      let total = Money.zero(LOCAL_CURRENCY)
      for (const o of orders) {
        const open = invoiceableLines(o, byOrder.get(o.id) ?? [])
        if (!open.length) continue
        const amount = open.reduce((s, b) => s.add(shareOf(b.line, b.qty, o.currency_code)), Money.zero(o.currency_code))
        const local = o.currency_code === LOCAL_CURRENCY ? amount : convertMoney(amount, o.rate, LOCAL_CURRENCY)
        total = total.add(local)
        const [moves, invoices] = await Promise.all([
          deps.t.moves.find({ order_id: o.id, kind: 'delivery', is_cancelled: 0 }),
          withFinance ? deps.finance.invoicesOf(o.id) : [],
        ])
        const last = moves.reduce((m, x) => (x.created_at > m ? x.created_at : m), '')
        rows.push({
          orderId: o.id,
          version: o.version,
          number: o.number,
          customerId: o.customer_id,
          customerName: names.get(o.customer_id)?.name ?? '',
          currencyCode: o.currency_code,
          amount: amount.toDecimalString(),
          amountLocal: local.toDecimalString(),
          lastDelivery: last ? localDate(new Date(last)) : '',
          draftInvoiceId: invoices.find(isOpen)?.id ?? null,
        })
      }
      rows.sort((a, b) => (a.lastDelivery || '9').localeCompare(b.lastDelivery || '9') || a.number.localeCompare(b.number))
      return { rows, totalLocal: total.toDecimalString(), canInvoice: withFinance && creates }
    },
  }
  return [card, lines, documents, billable]
}
