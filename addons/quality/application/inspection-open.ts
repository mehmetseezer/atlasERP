/**
 * Olaydan muayene açma (iş kuralları 2, 5, 6). İç komutlar olay tüketicilerinden, sistem kimliğiyle çalışır:
 * mal kabul yapan kullanıcıya kalite izni gerekmez.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetInspectionStatusBySource, type SourceInspectionDto } from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import type { QualityDeps } from './deps.ts'
import { insertInspection, toInspection } from './inspection.ts'
import { findPlan, type PlanTarget } from './plan-match.ts'

export interface OpenLine {
  readonly variantId: string
  /** Stok biriminde */
  readonly qty: string
  readonly lots?: ReadonlyArray<{ readonly code: string; readonly qty: string }>
  readonly held?: boolean
}
export interface OpenInput {
  readonly trigger: PlanTarget['trigger']
  readonly sourceType: string
  readonly sourceId: string
  readonly sourceNo: string
  readonly supplierId?: string | null
  readonly warehouseId?: string
  readonly workcenterId?: string
  readonly lines: readonly OpenLine[]
}
export const OpenInspections = defineCommand<OpenInput, { readonly opened: number }>('quality.open-inspections.v1')
export const CloseSourceInspections = defineCommand<{ readonly sourceType: string; readonly sourceId: string }, void>('quality.close-source-inspections.v1')

/** Her lot ayrı muayenedir; seri takipli üründe satırın bütün serileri tek muayenede toplanır. */
export function partiesOf(line: OpenLine, tracking: string): Array<{ readonly qty: string; readonly lotNo: string; readonly serials: string }> {
  if (!line.lots?.length) return [{ qty: line.qty, lotNo: '', serials: '' }]
  if (tracking === 'serial') return [{ qty: line.qty, lotNo: '', serials: line.lots.map((l) => l.code).join('\n') }]
  return line.lots.map((l) => ({ qty: l.qty, lotNo: l.code, serials: '' }))
}

function assertSystem(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca olay tüketicilerine açıktır.'))
}

export function openCommandHandlers(deps: QualityDeps) {
  const open: CommandHandlerRegistration<OpenInput, { readonly opened: number }> = {
    command: OpenInspections,
    access: { permission: 'quality.inspection.create' },
    async handle(input, ctx) {
      assertSystem(ctx)
      let opened = 0
      for (const line of input.lines) {
        const plan = await findPlan(deps, { trigger: input.trigger, variantId: line.variantId, supplierId: input.supplierId ?? null, ...(input.workcenterId ? { workcenterId: input.workcenterId } : {}) })
        if (!plan) continue
        const { tracking } = await deps.s.product(line.variantId)
        for (const party of partiesOf(line, tracking)) {
          await insertInspection(deps, ctx, plan, {
            variant_id: line.variantId,
            lot_no: party.lotNo,
            qty_received: format(parse(party.qty, QTY), QTY),
            supplier_id: input.trigger === 'receipt' ? (input.supplierId ?? null) : null,
            warehouse_id: input.warehouseId ?? '',
            inspector_id: plan.inspector_id,
            notes: '',
            trigger: input.trigger,
            source_type: input.sourceType,
            source_id: input.sourceId,
            source_no: input.sourceNo,
            blocks_shipment: input.trigger === 'delivery' ? plan.blocks_shipment : 0,
            held: line.held ? 1 : 0,
            serials: party.serials,
          })
          opened++
        }
      }
      return { opened }
    },
  }
  const close: CommandHandlerRegistration<{ readonly sourceType: string; readonly sourceId: string }, void> = {
    command: CloseSourceInspections,
    access: { permission: 'quality.inspection.cancel' },
    async handle(input, ctx) {
      assertSystem(ctx)
      for (const row of await deps.t.inspections.find({ source_type: input.sourceType, source_id: input.sourceId })) {
        if (row.status !== 'pending' && row.status !== 'in_progress') continue
        await deps.t.inspections.updateVersioned({ id: row.id }, row.version, { status: 'cancelled', updated_at: ctx.now().toISOString() })
        ctx.audit.resource('quality.inspection', row.id, { status: { before: row.status, after: 'cancelled' } })
        await ctx.activity.note('quality.inspection', row.id, sourceText('{source_no} iptal edildiği için muayene kapandı.', { source_no: row.source_no }))
      }
    },
  }
  return [open, close]
}

export function sourceStatusHandler(deps: QualityDeps): QueryHandlerRegistration<{ readonly sourceType: string; readonly sourceId: string }, SourceInspectionDto[]> {
  return {
    query: GetInspectionStatusBySource,
    access: { permission: 'quality.inspection.read' },
    async handle(input) {
      return (await deps.t.inspections.find({ source_type: input.sourceType, source_id: input.sourceId }, { orderBy: [['number', 'asc']] })).map((row) => {
        const { id, number, status, variantId, lotNo, qtyReceived, qtyAccepted, qtyRejected, held } = toInspection(row)
        return { id, number, status, variantId, lotNo, qtyReceived, qtyAccepted, qtyRejected, held }
      })
    },
  }
}
