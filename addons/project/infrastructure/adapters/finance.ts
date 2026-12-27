/**
 * finance opsiyonel bağımlılığı (Modül Kitapçığı project, kural 3): zaman faturasının taslağını finance açar. Fatura
 * iptal edilir ya da taslağı silinirse zaman kayıtları yeniden faturalanabilir olur.
 */
import { AuthorizationError, __ } from '@atlas/kernel'
import { withInputLabels, type CommandBus, type QueryBus, type SubscriberRegistry } from '@atlas/sdk'
import { ListUsers } from '@atlas/addon-base/contracts'
import { CreateInvoiceDraft, InvoiceCancelledV1, InvoiceDraftDeletedV1, parseInvoiceCancelledV1, parseInvoiceDraftDeletedV1 } from '@atlas/addon-finance/contracts'
import { ReleaseInvoicedTimesheets, type Invoicing } from '../../application/billing.ts'

const MODULE = 'project'
/** UN/ECE Rec 20: saat ve adet */
const UNITS = { hour: 'HUR', piece: 'C62' } as const

export const projectInvoicing = (bus: () => QueryBus, commands: () => CommandBus, available: () => boolean): Invoicing => ({
  available,
  async names() {
    try {
      return new Map((await bus().ask(ListUsers, { includeInactive: true })).map((u) => [u.id, u.name]))
    } catch (error) {
      if (error instanceof AuthorizationError) return new Map()
      throw error
    }
  },
  async openDraft({ project, lines, ...head }) {
    const source = { module: MODULE, type: 'project.project', id: project.id }
    try {
      const invoice = await withInputLabels({ 'partnerId': __('Müşteri'), 'invoiceDate': __('Fatura tarihi'), 'lines[].unitPrice': __('Saat ücreti ya da tutar'), 'lines[].taxIds': __('Fatura vergisi') }, () =>
        commands().dispatch(CreateInvoiceDraft, {
          ...head,
          source,
          notes: `Proje: ${project.code} ${project.name}`,
          lines: lines.map((l) => ({
            description: l.description,
            qty: l.qty,
            uomCode: UNITS[l.unit],
            unitPrice: l.price,
            taxIds: project.tax_id ? [project.tax_id] : [],
            accountRole: 'service' as const,
            source: { ...source, lineId: l.id },
          })),
        })
      )
      return invoice.id
    } catch (error) {
      if (error instanceof AuthorizationError)
        throw new AuthorizationError(__('Fatura taslağı açmak için rolünüzde "Satış faturası taslağı aç" (finance.invoice.create) izni de olmalı.'), { cause: error })
      throw error
    }
  },
})

export function registerFinanceEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'project.time-invoice-cancelled',
    event: InvoiceCancelledV1,
    async handle({ payload }, ctx) {
      const e = parseInvoiceCancelledV1(payload)
      if (e.source?.module === MODULE) await ctx.commands.dispatch(ReleaseInvoicedTimesheets, { invoiceId: e.invoiceId })
    },
  })
  subscribe.register({
    name: 'project.time-invoice-draft-deleted',
    event: InvoiceDraftDeletedV1,
    async handle({ payload }, ctx) {
      const e = parseInvoiceDraftDeletedV1(payload)
      if (e.source?.module === MODULE) await ctx.commands.dispatch(ReleaseInvoicedTimesheets, { invoiceId: e.invoiceId })
    },
  })
}
