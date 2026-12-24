/**
 * finance opsiyonel bağımlılığı (Modül Kitapçığı sales, iş kuralı 5): carinin açık bakiyesi
 * finance `GetPartnerExposure` sorgusundan gelir. finance kurulu değilse bakiye bilinmiyor sayılır
 * ve kredi kontrolü yalnızca açık siparişlerle yapılır. "Faturala" (iş kuralı 8) taslağı
 * `CreateInvoiceDraft` komutuyla açar.
 */
import { AuthorizationError } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { CreateInvoiceDraft, GetInvoice, GetPartnerExposure, ListInvoicesBySource } from '@atlas/addon-finance/contracts'
import type { Finance, Modules } from '../../application/ports/catalog.ts'

const SOURCE = { module: 'sales', type: 'sales.order' } as const

const explain = (error: unknown) => {
  if (error instanceof AuthorizationError)
    return new AuthorizationError(
      'Siparişi faturalamak için rolünüzde "Satış faturalarını görüntüle" (finance.invoice.read) ve "Satış faturası taslağı aç" (finance.invoice.create) izinleri de olmalı.',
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
            'Kredi kontrolü için rolünüzde "Cari bakiye, ekstre ve risk kullanımını görüntüle" (finance.ledger.read) izni de olmalı.',
            { cause: error }
          )
        throw error
      }
    },
    async invoicesOf(orderId) {
      try {
        const rows = await bus().ask(ListInvoicesBySource, { ...SOURCE, id: orderId })
        // İade faturası da siparişin kaynak bağını taşır ama faturalanan miktarı değiştirmez.
        return rows
          .filter((r) => r.type === 'sale')
          .map((r) => ({ id: r.id, number: r.number, status: r.status }))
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
  }
}
