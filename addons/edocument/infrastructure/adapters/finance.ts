/**
 * finance sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden): fatura numarası (finance iş kuralı 1),
 * iptal kontrolü (iş kuralı 5), fatura ekranındaki e-Belge paneli ve kaynak faturanın okunması.
 */
import { NotFoundError, __ } from '@atlas/kernel'
import { allow, deny, type CommandBus, type ExtensionRegistry, type QueryBus } from '@atlas/sdk'
import {
  CanCancelInvoice,
  CreateVendorBillDraft,
  GetInvoice,
  GetVendorBill,
  InvoiceNumbering,
  InvoicePanel,
  ListVendorBills,
} from '@atlas/addon-finance/contracts'
import {
  GetDocumentStatusBySource,
  GetInvoicePlan,
  type EDocumentDto,
  type InvoicePlanDto,
} from '../../contracts/index.ts'
import { AssignDocument, CheckInvoiceCancel } from '../../application/documents.ts'
import type { Invoices } from '../../application/ports/sources.ts'
import type { Bills } from '../../application/ports/targets.ts'

export {
  InvoiceCancelledV1,
  InvoicePostedV1,
  parseInvoiceCancelledV1,
  parseInvoicePostedV1,
} from '@atlas/addon-finance/contracts'

const VENDOR_SIDE = new Set(['purchase', 'purchase_return', 'freelance', 'expense_slip'])

export function financeInvoices(bus: () => QueryBus): Invoices {
  return {
    async get(id, type) {
      try {
        return await bus().ask(VENDOR_SIDE.has(type) ? GetVendorBill : GetInvoice, { id })
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    async supplierReference(id) {
      const bill = await bus().ask(GetVendorBill, { id })
      return { number: bill.supplierInvoiceNo, date: bill.invoiceDate }
    },
  }
}

/** Gelen e-Faturanın alış faturası; taslak açma yetkisi finansta denetlenir. */
export function financeBills(bus: () => QueryBus, commands: () => CommandBus): Bills {
  return {
    async find(id) {
      try {
        const b = await bus().ask(GetVendorBill, { id })
        return b.status === 'cancelled' ? undefined : { id: b.id, number: b.number }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    async drafts(partnerId) {
      const found = await bus().ask(ListVendorBills, { partnerId, status: 'draft', type: 'purchase' })
      return found.map((b) => ({
        id: b.id,
        supplierNo: b.supplierInvoiceNo,
        label: [b.supplierInvoiceNo || __('Taslak'), b.invoiceDate.split('-').reverse().join('.'), `${b.totals.payable} ${b.currencyCode}`].join(' · '),
      }))
    },
    async create({ inboxId, ...input }) {
      const b = await commands().dispatch(CreateVendorBillDraft, {
        ...input,
        source: { module: 'edocument', type: 'inbox', id: inboxId },
      })
      return { id: b.id, number: b.number, payable: b.totals.payable }
    },
  }
}

/** Komut, kesinleştirmenin transaction'ına katılır: fatura kesinleşmezse numara da tüketilmez. */
export function registerInvoiceNumbering(extensions: ExtensionRegistry, commands: () => CommandBus): void {
  extensions.provide(InvoiceNumbering, async ({ invoiceId, type }) => {
    const { documentNo } = await commands().dispatch(AssignDocument, { invoiceId, type })
    return documentNo || undefined
  })
}

export function registerCancelCheck(extensions: ExtensionRegistry): void {
  extensions.decide(CanCancelInvoice, async ({ invoiceId }, ctx) => {
    const { blocker } = await ctx.queries.ask(CheckInvoiceCancel, { invoiceId })
    return blocker ? deny(blocker) : allow
  })
}

type PanelView = (doc: EDocumentDto | null, plan: InvoicePlanDto) => Readonly<Record<string, unknown>> | undefined

/** `view`: panel şablonunun verisi (presentation); undefined dönerse panel görünmez. */
export function registerInvoicePanel(extensions: ExtensionRegistry, view: PanelView): void {
  extensions.panel(InvoicePanel, {
    id: 'invoice-document',
    title: 'e-Belge',
    template: 'edocument::panels/document',
    permission: 'edocument.document.read',
    order: 50,
    async load({ invoiceId, type, status }, ctx) {
      const doc = await ctx.queries.ask(GetDocumentStatusBySource, { module: 'finance', type: 'invoice', id: invoiceId })
      const plan: InvoicePlanDto =
        doc || (status !== 'draft' && status !== 'pending_approval')
          ? { outcome: 'none' }
          : await ctx.queries.ask(GetInvoicePlan, { invoiceId, type })
      return view(doc, plan)
    },
  })
}
