/**
 * finance opsiyonel bağımlılığı (Modül Kitapçığı sales, iş kuralı 5): carinin açık bakiyesi
 * finance `GetPartnerExposure` sorgusundan gelir. finance kurulu değilse bakiye bilinmiyor sayılır
 * ve kredi kontrolü yalnızca açık siparişlerle yapılır. "Faturala" (iş kuralı 8) taslağı
 * `CreateInvoiceDraft` komutuyla açar.
 */
import { AuthorizationError, __ } from '@atlas/kernel'
import { allow, deny, type CommandBus, type ExtensionRegistry, type QueryBus } from '@atlas/sdk'
import {
  CanPostInvoice,
  CreateInvoiceDraft,
  CreateSourceReturnInvoices,
  GetInvoice,
  GetPartnerBalance,
  GetPartnerBalanceSummary,
  GetPartnerExposure,
  GetSourceReturn,
  ListInvoicesBySource,
  UninvoicedDispatches,
} from '@atlas/addon-finance/contracts'
import { invoicePostBlocker } from '../../application/fulfilment.ts'
import { uninvoicedDispatches } from '../../application/invoicing.ts'
import type { SalesTables } from '../../application/rows.ts'
import type { Finance, Modules, ReturnInvoiceRequest } from '../../application/ports/catalog.ts'

const SOURCE = { module: 'sales', type: 'sales.order' } as const

const explain = (error: unknown) => {
  if (error instanceof AuthorizationError)
    return new AuthorizationError(
      __('Siparişi faturalamak için rolünüzde "Satış faturalarını görüntüle" (finance.invoice.read) ve "Satış faturası taslağı aç" (finance.invoice.create) izinleri de olmalı.'),
      { cause: error }
    )
  return error
}

const returnInput = (r: ReturnInvoiceRequest) => ({
  source: { module: SOURCE.module, type: 'sales.return', id: r.returnId },
  order: { ...SOURCE, id: r.orderId },
  lines: r.lines.map(({ uomCode, ...l }) => ({ ...l, ...(uomCode ? { uomCode } : {}) })),
})

const explainReturn = (error: unknown) => {
  if (error instanceof AuthorizationError)
    return new AuthorizationError(
      __('İade faturası açmak için rolünüzde "Satış faturalarını görüntüle" (finance.invoice.read) ve "Satış faturası taslağı aç" (finance.invoice.create) izinleri de olmalı.'),
      { cause: error }
    )
  return error
}

export function salesFinance(bus: () => QueryBus, commands: () => CommandBus, modules: Modules): Finance {
  return {
    async partnerBalance(customerId) {
      if (!modules.has('finance')) return null
      try {
        return (await bus().ask(GetPartnerExposure, { partnerId: customerId })).total
      } catch (error) {
        if (error instanceof AuthorizationError)
          throw new AuthorizationError(
            __('Kredi kontrolü için rolünüzde "Cari bakiye, ekstre ve risk kullanımını görüntüle" (finance.ledger.read) izni de olmalı.'),
            { cause: error }
          )
        throw error
      }
    },
    async balanceSummary(customerId) {
      if (!modules.has('finance')) return null
      const allowed = async <T>(read: () => Promise<T>): Promise<T | null> => {
        try {
          return await read()
        } catch (error) {
          if (error instanceof AuthorizationError) return null
          throw error
        }
      }
      const summary = await allowed(() => bus().ask(GetPartnerBalanceSummary, { partnerId: customerId }))
      if (summary) return { exposure: summary.exposure, overdue: summary.overdue }
      // Ekstre görebilen rol (finance.ledger.read) özet iznini ayrıca istemez.
      return allowed(async () => {
        const [exposure, balance] = await Promise.all([bus().ask(GetPartnerExposure, { partnerId: customerId }), bus().ask(GetPartnerBalance, { partnerId: customerId })])
        return { exposure: exposure.total, overdue: balance.overdue }
      })
    },
    async orderInvoices(orderId) {
      if (!modules.has('finance')) return null
      try {
        const rows = await bus().ask(ListInvoicesBySource, { ...SOURCE, id: orderId })
        return rows.map((r) => ({
          id: r.id,
          number: r.number,
          status: r.status,
          isReturn: r.type !== 'sale',
          date: r.invoiceDate,
          dueDate: r.dueDate,
          currencyCode: r.currencyCode,
          payable: r.totals.payable,
          residual: r.status === 'posted' ? r.residual : '0',
        }))
      } catch (error) {
        if (error instanceof AuthorizationError) return null
        throw error
      }
    },
    async invoicesOf(orderId) {
      try {
        const rows = await bus().ask(ListInvoicesBySource, { ...SOURCE, id: orderId })
        // İade faturası da siparişin kaynak bağını taşır ama faturalanan miktarı değiştirmez.
        return rows.filter((r) => r.type === 'sale').map((r) => ({ id: r.id, number: r.number, status: r.status }))
      } catch (error) {
        throw explain(error)
      }
    },
    async invoiceQtys(invoiceId, orderId) {
      try {
        return (await bus().ask(GetInvoice, { id: invoiceId })).lines.flatMap((l) =>
          l.source?.type === SOURCE.type && l.source.id === orderId ? [{ lineId: l.source.lineId, qty: l.qty }] : []
        )
      } catch (error) {
        throw explain(error)
      }
    },
    async draftInvoice(input) {
      const source = { ...SOURCE, id: input.orderId }
      try {
        const r = await commands().dispatch(CreateInvoiceDraft, {
          partnerId: input.partnerId,
          currencyCode: input.currencyCode,
          ...(input.paymentTermId ? { paymentTermId: input.paymentTermId } : {}),
          ...(input.notes ? { notes: input.notes } : {}),
          dispatchRefs: input.dispatchRefs,
          source,
          idempotencyKey: input.idempotencyKey,
          lines: input.lines.map((l) => ({
            variantId: l.variantId,
            description: l.description,
            qty: l.qty,
            ...(l.uomCode ? { uomCode: l.uomCode } : {}),
            unitPrice: l.unitPrice,
            discount: l.discount,
            taxIds: l.taxIds,
            ...(l.withholdingCode ? { withholdingCode: l.withholdingCode } : {}),
            ...(l.exemptionCode ? { exemptionCode: l.exemptionCode } : {}),
            source: { ...source, lineId: l.lineId },
          })),
        })
        return { id: r.id }
      } catch (error) {
        throw explain(error)
      }
    },
    async returnInvoices(input) {
      try {
        const r = await bus().ask(GetSourceReturn, returnInput(input))
        return {
          canCreate: r.canCreate,
          invoices: r.invoices.map((i) => ({
            id: i.id,
            number: i.number,
            status: i.status,
            invoiceDate: i.invoiceDate,
          })),
        }
      } catch (error) {
        throw explainReturn(error)
      }
    },
    async draftReturnInvoices(input) {
      try {
        return await commands().dispatch(CreateSourceReturnInvoices, { ...returnInput(input), notes: input.notes })
      } catch (error) {
        throw explainReturn(error)
      }
    },
  }
}

/** Siparişe bağlı satış faturası, faturalanabilir miktarı aşarsa kesinleşmez (iş kuralı 8). */
export function registerInvoiceChecks(extensions: ExtensionRegistry, t: SalesTables): void {
  extensions.decide(CanPostInvoice, async ({ type, lines }) => {
    if (type !== 'sale') return allow
    const ours = lines.filter((l) => l.source.module === SOURCE.module && l.source.type === SOURCE.type)
    const blocker = await invoicePostBlocker(
      t,
      ours.map((l) => ({ orderId: l.source.id, lineId: l.source.lineId, qty: l.qty, invoicedQty: l.invoicedQty }))
    )
    return blocker ? deny(blocker) : allow
  })
  // Sevk edilmiş ama faturası kesinleşmemiş irsaliyeler (finance iş kuralı 4)
  extensions.provide(UninvoicedDispatches, () => uninvoicedDispatches(t))
}
