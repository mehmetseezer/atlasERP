/**
 * Fırsatlar: düğmelerin başka modüllerdeki işi (üreten: atlas make:entity). Komutlar çağıranın
 * transaction'ına katılır: biri hata verirse durum da değişmez.
 */
import { __ } from '@atlas/kernel'
import { withInputLabels, type CommandBus } from '@atlas/sdk'
import { CreateQuotation as SalesCreateQuotation } from '@atlas/addon-sales/contracts'
import type { OpportunityActions } from '../../application/opportunity.ts'

export const opportunityActions = (commands: () => CommandBus): OpportunityActions => ({
  async run(id, record) {
    switch (id) {
      case 'quote':
        return (await withInputLabels({ 'customerId': __('Cari'), 'lines[].variantId': __('Satır: Ürün'), 'lines[].qty': __('Satır: Miktar'), 'lines[].unitPrice': __('Satır: Tahmini fiyat') }, () => commands().dispatch(SalesCreateQuotation, { customerId: record.partnerId, lines: record.lines.map((line) => ({ variantId: line.variantId, qty: line.qty, unitPrice: line.unitPrice })), source: record.id }))).id
      default:
        return undefined
    }
  },
})
