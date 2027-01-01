/**
 * finance alış faturası komutları (Modül Kitapçığı 15.3 `CreateVendorBillDraft`; Bölüm 4.4: yalnızca
 * adapters/ içinden). finance opsiyoneldir; komut çağıranın transaction'ına katılır.
 */
import { AuthorizationError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import {
  CreateVendorBillDraft,
  CreateVendorSourceReturnInvoices,
  GetPartnerBalance,
  GetPartnerBalanceSummary,
  GetVendorBill,
  GetVendorSourceReturn,
  ListVendorBills,
  ListVendorBillsBySource,
} from '@atlas/addon-finance/contracts'
import type { Bills, ReturnInvoiceRequest } from '../../application/ports/catalog.ts'

const SOURCE = { module: 'purchase', type: 'purchase.order' } as const

const explain = (error: unknown) => {
  if (error instanceof AuthorizationError)
    return new AuthorizationError(
      __('Siparişten alış faturası açmak için rolünüzde "Alış faturalarını görüntüle ve dışa aktar" (finance.vendor-bill.read) ve "Alış faturası taslağı aç, düzenle ve sil" (finance.vendor-bill.create) izinleri de olmalı.'),
      { cause: error }
    )
  return error
}

const returnInput = (r: ReturnInvoiceRequest) => ({
  source: { module: SOURCE.module, type: 'purchase.return', id: r.returnId },
  order: { ...SOURCE, id: r.orderId },
  lines: r.lines.map(({ uomCode, ...l }) => ({ ...l, ...(uomCode ? { uomCode } : {}) })),
})

const explainReturn = (error: unknown) => {
  if (error instanceof AuthorizationError)
    return new AuthorizationError(
      __('İade faturası açmak için rolünüzde "Alış faturalarını görüntüle ve dışa aktar" (finance.vendor-bill.read) ve "Alış faturası taslağı aç, düzenle ve sil" (finance.vendor-bill.create) izinleri de olmalı.'),
      { cause: error }
    )
  return error
}

/** Görme yetkisi olmayan kullanıcıda bilgi yoktur; hata değildir. */
async function allowed<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof AuthorizationError) return null
    throw error
  }
}

export function financeBills(bus: () => QueryBus, commands: () => CommandBus): Bills {
  return {
    async unordered(from, to) {
      const rows = await allowed(() => bus().ask(ListVendorBills, { status: 'posted' }))
      return rows && rows
        .filter((r) => r.source?.module !== SOURCE.module && r.invoiceDate >= from && r.invoiceDate <= to)
        .map((r) => ({ partnerId: r.partnerId, partnerName: r.partnerName, isReturn: r.type !== 'purchase', totalLocal: r.totals.totalLocal }))
    },
    async billsOf(orderId) {
      try {
        const rows = await bus().ask(ListVendorBillsBySource, { ...SOURCE, id: orderId })
        // İade faturası da siparişin kaynak bağını taşır ama faturalanan miktarı değiştirmez.
        return rows
          .filter((r) => r.type === 'purchase')
          .map((r) => ({ id: r.id, number: r.number, status: r.status }))
      } catch (error) {
        throw explain(error)
      }
    },
    async orderBills(orderId) {
      return allowed(async () =>
        (await bus().ask(ListVendorBillsBySource, { ...SOURCE, id: orderId })).map((r) => ({
          id: r.id,
          number: r.number,
          status: r.status,
          isReturn: r.type !== 'purchase',
          date: r.invoiceDate,
          dueDate: r.dueDate,
          currencyCode: r.currencyCode,
          payable: r.totals.payable,
          residual: r.status === 'posted' ? r.residual : '0',
        }))
      )
    },
    async balance(supplierId) {
      const summary = await allowed(() => bus().ask(GetPartnerBalanceSummary, { partnerId: supplierId }))
      if (summary) return { balance: summary.exposure, overdue: summary.overdue }
      // Ekstre görebilen rol (finance.ledger.read) özet iznini ayrıca istemez.
      return allowed(async () => {
        const b = await bus().ask(GetPartnerBalance, { partnerId: supplierId })
        return { balance: b.balance, overdue: b.overdue }
      })
    },
    async billQtys(invoiceId, orderId) {
      try {
        return (await bus().ask(GetVendorBill, { id: invoiceId })).lines.flatMap((l) =>
          l.source?.type === SOURCE.type && l.source.id === orderId ? [{ lineId: l.source.lineId, qty: l.qty }] : []
        )
      } catch (error) {
        throw explain(error)
      }
    },
    async draftBill(input) {
      const source = { ...SOURCE, id: input.orderId }
      try {
        const r = await commands().dispatch(CreateVendorBillDraft, {
          partnerId: input.partnerId,
          currencyCode: input.currencyCode,
          ...(input.paymentTermId ? { paymentTermId: input.paymentTermId } : {}),
          ...(input.notes ? { notes: input.notes } : {}),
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
        const r = await bus().ask(GetVendorSourceReturn, returnInput(input))
        return {
          canCreate: r.canCreate,
          invoices: r.invoices.map((i) => ({ id: i.id, number: i.number, status: i.status, invoiceDate: i.invoiceDate })),
        }
      } catch (error) {
        throw explainReturn(error)
      }
    },
    async draftReturnInvoices(input) {
      try {
        return await commands().dispatch(CreateVendorSourceReturnInvoices, { ...returnInput(input), notes: input.notes })
      } catch (error) {
        throw explainReturn(error)
      }
    },
  }
}
