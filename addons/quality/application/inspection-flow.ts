/** Muayene düğmelerinin kuralları (iş kuralları 3, 5, 6): karar, karantinadan serbest bırakma ve ret için uygunsuzluk. */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { HoldInspection, type InspectionDto, type NcrSourceType } from '../contracts/index.ts'
import { decide, serialsOf, type Decision } from '../domain/decision.ts'
import type { QualityDeps } from './deps.ts'
import { moveGoods, type Goods } from './goods.ts'
import { sheetTotals } from './inspection-sheet.ts'
import { openNcr } from './ncr.ts'
import type { InspectionRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export type InspectionStep = 'start' | 'accept' | 'deviate' | 'reject' | 'cancel'

const goodsOf = (row: InspectionRow, qty: string, serials = row.serials): Goods => ({ variantId: row.variant_id, warehouseId: row.warehouse_id, qty, lotNo: row.lot_no, serials })
const sourceOf = (row: InspectionRow) => ({ type: 'quality.inspection', id: row.id, no: row.number }) as const

const NCR_SOURCE: Record<string, NcrSourceType> = { receipt: 'supplier', operation: 'production' }

/** Geçişin kurallarını çalıştırır ve kayda yazılacak alanları döner; `row` düğmenin sorduğu bilgileri de taşır. */
export async function applyInspectionStep(deps: QualityDeps, ctx: HandlerContext, step: InspectionStep, row: InspectionRow): Promise<Partial<InspectionRow>> {
  if (step === 'start') return row.inspector_id ? {} : { inspector_id: ctx.principal?.userId ?? null }
  if (step === 'cancel') {
    if (row.held === 1) throw new ConflictError(__('Mal karantinada; muayene iptal edilmez, kabul ya da ret kararı verin.'))
    if (row.trigger === 'delivery' && row.blocks_shipment === 1) throw new ConflictError(__('Bu muayene sevkiyatı bekletiyor; iptal edilmez, kabul ya da ret kararı verin. Sevkiyat iptal edilirse kendiliğinden kapanır.'))
    return {}
  }
  const totals = await sheetTotals(deps, row)
  const decision: Decision = step === 'reject' ? { kind: 'reject', qtyRejected: row.qty_rejected ?? '0', rejectedSerials: serialsOf(row.rejected_serials) } : { kind: step }
  const outcome = decide(
    {
      lotQty: row.qty_received,
      acceptNumber: row.accept_number ?? 0,
      missing: totals.missing,
      defects: totals.defects,
      criticalDefects: totals.criticalDefects,
      criticalRejectsAll: (await loadSettings(deps.t.settings)).criticalRejectsAll,
      serials: serialsOf(row.serials),
    },
    decision
  )
  if ('problem' in outcome) throw new ValidationError(outcome.problem, [])

  const all = serialsOf(row.serials)
  const rejectedSerials = outcome.accepted === '0' ? all : serialsOf(row.rejected_serials)
  if (row.held === 1) await moveGoods(deps, ctx, 'release', sourceOf(row), goodsOf(row, outcome.accepted, all.filter((s) => !rejectedSerials.includes(s)).join('\n')))
  if (step === 'reject') {
    const plan = await deps.t.plans.findOne({ id: row.plan_id })
    // Reddedilen mal karantinada kalır; sorumluluğu uygunsuzluğa geçer.
    await openNcr(deps, ctx, {
      subject: `${row.number} muayenesinde ret`,
      source_type: NCR_SOURCE[row.trigger ?? ''] ?? 'internal',
      source_ref: row.source_no || row.number,
      severity: totals.criticalDefects > 0 ? 'critical' : 'major',
      variant_id: row.variant_id,
      lot_no: row.lot_no,
      qty: outcome.rejected,
      supplier_id: row.supplier_id,
      responsible_id: plan?.reject_notify_id ?? null,
      description: row.decision_note,
      inspection_id: row.id,
      warehouse_id: row.warehouse_id,
      held: row.held,
      serials: rejectedSerials.join('\n'),
    })
  }
  return {
    qty_accepted: outcome.accepted,
    qty_rejected: outcome.rejected,
    rejected_serials: step === 'reject' ? rejectedSerials.join('\n') : '',
    decided_on: localDate(ctx.now()),
    held: 0,
  }
}

/** Karantinaya alınmamış partiyi muayene sürerken karantinaya alır. */
export function holdInspectionHandler(deps: QualityDeps, toDto: (row: InspectionRow) => InspectionDto): CommandHandlerRegistration<{ readonly id: string }, InspectionDto> {
  return {
    command: HoldInspection,
    access: { permission: 'quality.inspection.update' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const row = await deps.t.inspections.lockForUpdate({ id })
      if (!row) throw new NotFoundError(__('Muayene bulunamadı.'))
      if (row.held === 1) throw new ConflictError(__('Mal zaten karantinada.'))
      if (row.status !== 'pending' && row.status !== 'in_progress') throw new ConflictError(__('Yalnızca sonuçlanmamış muayenenin malı karantinaya alınır.'))
      if (row.trigger === 'delivery') throw new ConflictError(__('Çıkış kontrolündeki mal sevkiyata ayrılmıştır; karantinaya alınmaz.'))
      await moveGoods(deps, ctx, 'hold', sourceOf(row), goodsOf(row, row.qty_received))
      const patch = { held: 1, updated_at: ctx.now().toISOString() }
      const version = await deps.t.inspections.updateVersioned({ id }, row.version, patch)
      ctx.audit.resource('quality.inspection', id, { held: { before: false, after: true } })
      return toDto({ ...row, ...patch, version })
    },
  }
}
