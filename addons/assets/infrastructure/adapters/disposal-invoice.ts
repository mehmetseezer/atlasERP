/**
 * Sabit kıymet satışının finans bağı (Modül Kitapçığı assets, iş kuralı 7): fatura taslağını finance açar, assets
 * yalnızca kaynağını verir. Alıcı ve vergi seçenekleri de finansın sözleşmesinden okunur.
 */
import { AuthorizationError, __ } from '@atlas/kernel'
import { withInputLabels, type CommandBus, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
import { CreateInvoiceDraft, GetInvoiceLookups } from '@atlas/addon-finance/contracts'
import type { OpenSaleInvoice } from '../../application/disposal.ts'
import { GetDisposalLookups } from '../../contracts/index.ts'
import { CURRENCY } from '../../domain/depreciation.ts'

export const openSaleInvoice =
  (commands: () => CommandBus): OpenSaleInvoice =>
  async (disposal, asset) => {
    const source = { module: 'assets', type: 'assets.disposal', id: disposal.id }
    try {
      const invoice = await withInputLabels({ 'partnerId': __('Alıcı'), 'lines[].unitPrice': __('Satış bedeli'), 'lines[].taxIds': __('Satış vergisi') }, () =>
        commands().dispatch(CreateInvoiceDraft, {
          partnerId: disposal.buyerId,
          currencyCode: CURRENCY,
          invoiceDate: disposal.disposedOn,
          source,
          idempotencyKey: `assets.disposal:${disposal.id}`,
          lines: [
            {
              description: `${asset.code} ${asset.name}`.slice(0, 200),
              qty: '1',
              unitPrice: disposal.saleAmount!,
              accountRole: 'asset',
              ...(disposal.saleTaxId ? { taxIds: [disposal.saleTaxId] } : {}),
              source: { ...source, lineId: asset.id },
            },
          ],
        })
      )
      return invoice.id
    } catch (error) {
      if (error instanceof AuthorizationError)
        throw new AuthorizationError(__('Satış için rolünüzde "Satış faturası taslağı aç" (finance.invoice.create) izni de olmalı.'), { cause: error })
      throw error
    }
  }

export const disposalLookupsHandler = (bus: () => QueryBus): QueryHandlerRegistration<Record<string, never>, { readonly buyers: readonly Option[]; readonly taxes: readonly Option[] }> => ({
  query: GetDisposalLookups,
  access: { permission: 'assets.disposal.read' },
  async handle() {
    try {
      const { partners, taxes } = await bus().ask(GetInvoiceLookups, { direction: 'out' })
      return {
        buyers: partners.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })),
        taxes: taxes.filter((t) => t.type === 'vat').map((t) => ({ value: t.id, label: t.name })),
      }
    } catch (error) {
      if (error instanceof AuthorizationError) return { buyers: [], taxes: [] }
      throw error
    }
  },
})
type Option = { value: string; label: string }
