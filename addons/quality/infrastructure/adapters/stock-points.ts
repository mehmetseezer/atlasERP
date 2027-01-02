/** Stokun genişleme noktalarına katkılar (iş kuralları 2 ve 6): kabulde karantina, sevkte bekletme, transfer ekranında muayeneler. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { CanShip, ReceiptDestination, TransferPanel } from '@atlas/addon-stock/contracts'
import { GetInspectionStatusBySource, InspectionMachine } from '../../contracts/index.ts'
import { FindShipmentHold, NeedsReceiptInspection } from '../../application/plan-match.ts'

export function registerStockPoints(extensions: ExtensionRegistry): void {
  extensions.provide(ReceiptDestination, async (input, ctx) =>
    (await ctx.queries.ask(NeedsReceiptInspection, { variantId: input.variantId, supplierId: input.partnerId })) ? { quarantine: true as const } : undefined
  )
  extensions.decide(CanShip, async (input, ctx) => {
    if (input.ownerId) return { allow: true }
    const reason = await ctx.queries.ask(FindShipmentHold, { transferId: input.transferId, lines: input.lines.map((l) => ({ variantId: l.variantId, qty: l.stockQty ?? l.qty })) })
    return reason ? { allow: false, reason } : { allow: true }
  })
  extensions.panel(TransferPanel, {
    id: 'transfer-inspections',
    title: 'Kalite muayeneleri',
    template: 'quality::inspections/_transfer_panel',
    permission: 'quality.inspection.read',
    async load(input, ctx) {
      const rows = await ctx.queries.ask(GetInspectionStatusBySource, { sourceType: 'stock.transfer', sourceId: input.transferId })
      if (!rows.length) return undefined
      return {
        rows: rows.map((r) => {
          const state = InspectionMachine.states.find((s) => s.id === r.status)
          return { ...r, badge: { text: state?.label ?? r.status, variant: state?.tone ?? 'neutral' } }
        }),
      }
    },
  })
}
