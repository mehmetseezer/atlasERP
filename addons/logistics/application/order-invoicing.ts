/** Müşteriye tek faturada birden çok iş (ADR-0077): bekleyenlerin listesi ve taslağın açılması. */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { compareDecimals, ID, localDate, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { InvoiceOrders, ListInvoiceableOrders, type InvoiceableOrderDto } from '../contracts/index.ts'
import { addDays, INVOICE_DAYS } from '../domain/charges.ts'
import { invoiceOrders, podMissing } from './billing.ts'
import { invoicedAmount } from './charges.ts'
import type { LogisticsDeps } from './deps.ts'
import { assertWholeJob } from './leg-rules.ts'
import { loadSettings } from './settings.ts'
import { orderChanges, type OrderRow } from './order.ts'

const INVOICE = { permission: 'logistics.order.invoice' } as const
const MAX_ORDERS = 200

/** Teslim edilen iş ya da ek ücreti olan iptal edilmiş iş; faturası açılmamış */
export const invoiceable = (o: OrderRow) => !o.parent_id && !o.invoice_id && (o.status === 'delivered' || (o.status === 'cancelled' && compareDecimals(o.charges_total, '0') > 0))

export function orderInvoicingCommandHandlers(deps: LogisticsDeps) {
  const { t } = deps
  const invoice: CommandHandlerRegistration<{ ids: readonly string[] }, { invoiceId: string }> = {
    command: InvoiceOrders,
    access: INVOICE,
    validate(input) {
      const ids = (input as { ids?: unknown } | null)?.ids
      if (!Array.isArray(ids) || !ids.length || ids.length > MAX_ORDERS || ids.some((id) => typeof id !== 'string' || !ID.test(id)))
        throw new ValidationError(__('Faturalanacak işleri seçin (en çok {max}).', { max: MAX_ORDERS }), [{ path: 'ids', message: __('zorunlu') }])
      return { ids: [...new Set(ids as string[])] }
    },
    async handle({ ids }, ctx) {
      const orders: OrderRow[] = []
      for (const id of [...ids].sort()) {
        const row = await t.orders.lockForUpdate({ id })
        if (!row) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
        assertWholeJob(row)
        if (!invoiceable(row)) throw new ConflictError(__('{number} faturalanacak durumda değil; teslim edilmemiş ya da faturası açılmış.', { number: row.number }))
        orders.push(row)
      }
      if (new Set(orders.map((o) => o.customer_id)).size > 1) throw new ConflictError(__('Tek faturada yalnızca aynı müşterinin işleri olur.'))
      orders.sort((a, b) => (a.number < b.number ? -1 : 1))
      const invoiceId = await invoiceOrders(deps, orders, localDate(ctx.now()))
      const updated_at = ctx.now().toISOString()
      for (const o of orders) {
        const patch = { ...(o.status === 'delivered' ? { status: 'invoiced' } : {}), invoice_id: invoiceId, updated_at }
        const version = await t.orders.updateVersioned({ id: o.id }, o.version, patch)
        ctx.audit.resource('logistics.order', o.id, orderChanges(o, { ...o, ...patch, version }))
      }
      return { invoiceId }
    },
  }
  return [invoice]
}

export function orderInvoicingQueryHandlers({ t, s }: LogisticsDeps) {
  const list: QueryHandlerRegistration<Record<string, never>, readonly InvoiceableOrderDto[]> = {
    query: ListInvoiceableOrders,
    access: INVOICE,
    async handle() {
      const { requirePod } = await loadSettings(t.settings)
      const rows = (await t.orders.select({ where: { status: { in: ['delivered', 'cancelled'] }, parent_id: null }, orderBy: [['delivered_on', 'asc']] })).filter(invoiceable)
      const names = new Map<string, string>()
      for (const o of rows) if (!names.has(o.customer_id)) names.set(o.customer_id, await s.partnerName(o.customer_id))
      return rows.map((o) => {
        const date = o.delivered_on ?? localDate(new Date(o.updated_at))
        return {
          id: o.id,
          number: o.number,
          customerId: o.customer_id,
          customerName: names.get(o.customer_id)!,
          customerRef: o.customer_ref,
          route: `${o.load_place} - ${o.unload_place}`,
          date,
          dueOn: addDays(date, INVOICE_DAYS),
          amount: invoicedAmount(o),
          cancelled: o.status === 'cancelled',
          podMissing: requirePod && podMissing(o),
        }
      })
    },
  }
  return [list]
}
