/**
 * stock sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden; isteğe bağlı bağımlılık): dönem kontrolü (stock
 * iş kuralı 9), transfer ve sayım ekranında muhasebe kaydı paneli, değerleme olayının çözülmesi (ADR-0034).
 */
import { sourceText } from '@atlas/kernel'
import { allow, deny, type EventDefinition, type ExtensionRegistry } from '@atlas/sdk'
import {
  CanMoveStockOnDate,
  CountPanel,
  TransferPanel,
  ValuationPostedV1,
  parseValuationPostedV1,
} from '@atlas/addon-stock/contracts'
import { IsPeriodOpen } from '../../contracts/index.ts'
import type { SourceDocument } from '../../application/ports/source-documents.ts'
import type { SourceEventReader } from './reader.ts'
import { sourceEntries, type PanelView } from './panels.ts'

export function registerStockExtensions(extensions: ExtensionRegistry, view: PanelView): void {
  extensions.decide(CanMoveStockOnDate, async ({ date }, ctx) => {
    const check = await ctx.queries.ask(IsPeriodOpen, { date, module: 'stock' })
    return check.open ? allow : deny(check.reason)
  })
  const panel = {
    title: sourceText('Muhasebe kaydı'),
    template: 'accounting::panels/entries',
    permission: 'accounting.entry.read',
  } as const
  // Değer değiştirmeyen harekette (aynı maliyetle depolar arası) olay yoktur; panel de görünmez.
  extensions.panel(TransferPanel, {
    ...panel,
    id: 'stock-transfer-entries',
    async load({ transferId: id }, ctx) {
      const { entries, events } = await sourceEntries(ctx.queries, { module: 'stock', type: 'stock_transfer', id })
      return events.length ? view(entries, events) : undefined
    },
  })
  extensions.panel(CountPanel, {
    ...panel,
    id: 'stock-count-entries',
    async load({ countId: id }, ctx) {
      const { entries, events } = await sourceEntries(ctx.queries, { module: 'stock', type: 'stock_count', id })
      return events.length ? view(entries, events) : undefined
    },
  })
}

export const STOCK_READERS: readonly SourceEventReader[] = [
  [
    ValuationPostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseValuationPostedV1(raw)
      const [type, id]: [SourceDocument['type'], string] = payload.countId
        ? ['stock_count', payload.countId]
        : payload.transferId
          ? ['stock_transfer', payload.transferId]
          : ['stock_move', payload.entries[0]?.moveId ?? '']
      return { kind: 'stock', payload, source: { type, id, no: payload.documentNo ?? '', date: payload.date } }
    },
  ],
]
