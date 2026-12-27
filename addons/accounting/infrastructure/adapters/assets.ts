/**
 * assets sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden; isteğe bağlı bağımlılık): dönem kontrolü,
 * amortisman ve elden çıkarma ekranında muhasebe kaydı paneli, olayların çözülmesi (ADR-0034).
 */
import { sourceText } from '@atlas/kernel'
import { allow, deny, type EventDefinition, type ExtensionRegistry } from '@atlas/sdk'
import {
  CanPostAssetOnDate,
  DepreciationPostedV1,
  DepreciationRunPanel,
  DisposalPanel,
  DisposedV1,
  RevaluationPanel,
  RevaluedV1,
  parseDepreciationPostedV1,
  parseDisposedV1,
  parseRevaluedV1,
} from '@atlas/addon-assets/contracts'
import { IsPeriodOpen } from '../../contracts/index.ts'
import { periodEnd } from '../../domain/periods.ts'
import type { SourceEventReader } from './reader.ts'
import { sourceEntries, type PanelView } from './panels.ts'

export function registerAssetExtensions(extensions: ExtensionRegistry, view: PanelView): void {
  extensions.decide(CanPostAssetOnDate, async ({ date }, ctx) => {
    const check = await ctx.queries.ask(IsPeriodOpen, { date, module: 'assets' })
    return check.open ? allow : deny(check.reason)
  })
  const panel = {
    title: sourceText('Muhasebe kaydı'),
    template: 'accounting::panels/entries',
    permission: 'accounting.entry.read',
  } as const
  extensions.panel(DepreciationRunPanel, {
    ...panel,
    id: 'depreciation-entries',
    async load({ runId: id, status }, ctx) {
      if (status !== 'posted') return undefined
      const { entries, events } = await sourceEntries(ctx.queries, { module: 'assets', type: 'depreciation', id })
      return view(entries, events)
    },
  })
  extensions.panel(RevaluationPanel, {
    ...panel,
    id: 'revaluation-entries',
    async load({ revaluationId: id, status }, ctx) {
      if (status !== 'posted') return undefined
      const { entries, events } = await sourceEntries(ctx.queries, { module: 'assets', type: 'revaluation', id })
      return view(entries, events)
    },
  })
  extensions.panel(DisposalPanel, {
    ...panel,
    id: 'disposal-entries',
    async load({ disposalId: id, status }, ctx) {
      if (status !== 'done') return undefined
      // Elden çıkarılan ayın amortismanı da bu ekrandan kesinleşir.
      const [last, own] = await Promise.all(
        ['depreciation', 'disposal'].map((type) => sourceEntries(ctx.queries, { module: 'assets', type, id }))
      )
      return view([...last!.entries, ...own!.entries], [...last!.events, ...own!.events])
    },
  })
}

export const ASSET_READERS: readonly SourceEventReader[] = [
  [
    RevaluedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseRevaluedV1(raw)
      return { kind: 'revaluation', payload, source: { type: 'revaluation', id: payload.revaluationId, no: payload.number, date: payload.date } }
    },
  ],
  [
    DepreciationPostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseDepreciationPostedV1(raw)
      const source = { type: 'depreciation', id: payload.sourceId, no: payload.sourceNo ?? '', date: periodEnd(payload.period) } as const
      return { kind: 'depreciation', payload, source }
    },
  ],
  [
    DisposedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseDisposedV1(raw)
      return {
        kind: 'disposal',
        payload,
        source: { type: 'disposal', id: payload.disposalId, no: payload.number ?? '', date: payload.date },
      }
    },
  ],
]
