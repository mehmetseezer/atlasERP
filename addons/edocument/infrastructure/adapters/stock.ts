/**
 * stock sözleşmeleri (isteğe bağlı bağımlılık; Mimari Kitapçık 4.4): sevkten e-İrsaliye, gelen e-İrsaliyeden mal kabul
 * emri ve transfer ekranındaki e-İrsaliye paneli.
 */
import { NotFoundError, __ } from '@atlas/kernel'
import type { CommandBus, ExtensionRegistry, QueryBus } from '@atlas/sdk'
import { CreateReceiptOrder, GetTransfer, ListTransfers, TransferPanel } from '@atlas/addon-stock/contracts'
import { GetDocumentStatusBySource, type EDocumentDto } from '../../contracts/index.ts'
import type { StockDocuments } from '../../application/ports/targets.ts'

export { DeliveryDoneV1, ReturnShippedV1, parseTransferDoneV1 } from '@atlas/addon-stock/contracts'

export function stockDocuments(bus: () => QueryBus, commands: () => CommandBus, installed: () => boolean): StockDocuments {
  const load = async (id: string) => {
    if (!installed()) return undefined
    try {
      return await bus().ask(GetTransfer, { id })
    } catch (error) {
      if (error instanceof NotFoundError) return undefined
      throw error
    }
  }
  return {
    installed,
    async despatch(id) {
      const t = await load(id)
      if (!t) return undefined
      return {
        id: t.id,
        number: t.number,
        type: t.type,
        status: t.status,
        partnerId: t.partnerId,
        doneDate: t.doneDate ?? '',
        sourceType: t.source?.type ?? '',
        sourceNo: t.source?.no ?? '',
        deliveryAddress: t.deliveryAddress,
        notes: t.notes,
        plate: t.vehiclePlate,
        trailer: t.trailerPlate,
        driver: { name: t.driverName, nationalId: t.driverNationalId },
        carrier: { name: t.carrier, taxId: t.carrierTaxId },
        lines: t.lines
          .filter((l) => /[1-9]/.test(l.qtyDone))
          .map((l) => ({ name: l.variantName, code: l.variantCode, qty: l.qtyDone, uomCode: l.uomCode })),
      }
    },
    async receipt(id) {
      const t = await load(id)
      return t && t.status !== 'cancelled' ? { id: t.id, number: t.number } : undefined
    },
    async openReceipts(partnerId) {
      if (!installed()) return []
      const found = await bus().ask(ListTransfers, { types: ['receipt'], partnerId })
      return found
        .filter((t) => t.status === 'waiting' || t.status === 'ready')
        .map((t) => ({ id: t.id, label: [t.number, t.sourceNo, __('{lineCount} satır', { lineCount: t.lineCount })].filter(Boolean).join(' · ') }))
    },
    async createReceipt({ inboxId, documentNo, partnerId, date, lines }) {
      const { transfer } = await commands().dispatch(CreateReceiptOrder, {
        source: { type: 'edocument.inbox', id: inboxId, no: documentNo },
        partnerId,
        date,
        lines: lines.map((l) => ({
          sourceLineId: `${inboxId}:${l.lineNo}`,
          variantId: l.variantId,
          qty: l.qty,
          ...(l.uomCode ? { uomCode: l.uomCode } : {}),
        })),
      })
      return transfer ? { id: transfer.id, number: transfer.number } : undefined
    },
  }
}

type PanelView = (doc: EDocumentDto | null, transfer: { readonly id: string; readonly due: boolean }) => Readonly<Record<string, unknown>> | undefined

/** Panel tamamlanmış çıkışta görünür; e-İrsaliyesi yoksa düzenleme düğmesi taşır. */
export function registerTransferPanel(extensions: ExtensionRegistry, view: PanelView): void {
  extensions.panel(TransferPanel, {
    id: 'transfer-despatch',
    title: 'e-İrsaliye',
    template: 'edocument::panels/despatch',
    permission: 'edocument.document.read',
    async load({ transferId, type, status }, ctx) {
      if ((type !== 'delivery' && type !== 'return_out') || status === 'cancelled') return undefined
      const doc = await ctx.queries.ask(GetDocumentStatusBySource, { module: 'stock', type: 'transfer', id: transferId })
      return view(doc, { id: transferId, due: status === 'done' })
    },
  })
}
