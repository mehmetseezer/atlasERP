/** Belgenin kontrol planı (iş kuralı 1). Genişleme noktaları da buradan sorar; modül dışından çağrılmaz. */
import { ConflictError, __ } from '@atlas/kernel'
import { defineQuery, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPlanDefaults, type PlanSampling } from '../contracts/index.ts'
import { QTY, parse } from '../domain/decimal.ts'
import { matchPlan } from '../domain/matching.ts'
import type { QualityDeps } from './deps.ts'
import type { InspectionRow, PlanRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export interface PlanTarget {
  readonly trigger: 'receipt' | 'operation' | 'delivery'
  readonly variantId: string
  readonly supplierId?: string | null
  readonly workcenterId?: string
}

export async function findPlan(deps: QualityDeps, target: PlanTarget): Promise<PlanRow | undefined> {
  const plans = await deps.t.plans.find({ trigger: target.trigger, active: 1 }, { orderBy: [['code', 'asc']] })
  if (!plans.length) return undefined
  const product = await deps.s.product(target.variantId)
  const byId = new Map(plans.map((p) => [p.id, p]))
  const found = matchPlan(
    plans.map((p) => ({ id: p.id, productId: p.product_id, categoryId: p.category_id, supplierId: p.supplier_id, workcenterId: p.workcenter_id })),
    { productId: product.templateId, categoryIds: await deps.s.categories(product.categoryId), supplierId: target.supplierId, workcenterId: target.workcenterId }
  )
  return found && byId.get(found.id)
}

/** Aynı kapsamda ikinci etkin plan olursa hangisinin geçerli olduğu belirsiz kalır. */
export async function assertOnlyPlan(deps: QualityDeps, plan: Pick<PlanRow, 'trigger' | 'product_id' | 'category_id' | 'supplier_id' | 'workcenter_id' | 'active'>, selfId?: string) {
  if (plan.active !== 1 || plan.trigger === 'manual') return
  const same = (await deps.t.plans.find({ trigger: plan.trigger, active: 1 })).find(
    (p) => p.id !== selfId && p.product_id === plan.product_id && p.category_id === plan.category_id && p.supplier_id === plan.supplier_id && p.workcenter_id === plan.workcenter_id
  )
  if (same) throw new ConflictError(__('Bu kapsamda etkin bir plan zaten var: {code} {name}. Onu güncelleyin ya da pasife alın.', { code: same.code, name: same.name }))
}

export interface ShipmentInput {
  readonly transferId: string
  readonly lines: ReadonlyArray<{ readonly variantId: string; readonly qty: string }>
}
/** Mal kabul edilirken karantinaya alınacak mı (iş kuralı 2) */
export const NeedsReceiptInspection = defineQuery<{ readonly variantId: string; readonly supplierId: string | null }, boolean>('quality.needs-receipt-inspection.v1')
/** Sevkiyatı bekleten neden; bekletme yoksa null (iş kuralı 6) */
export const FindShipmentHold = defineQuery<ShipmentInput, string | null>('quality.find-shipment-hold.v1')

/** Sevk eden kullanıcının kalite izni olmayabilir; cevap yalnızca var/yok ve muayene numarasıdır. */
const INTERNAL = { public: true } as const
const WAITING = ['pending', 'in_progress']

async function holdOf(deps: QualityDeps, input: ShipmentInput): Promise<string | null> {
  const inspections = (await deps.t.inspections.find({ source_type: 'stock.transfer', source_id: input.transferId, trigger: 'delivery' })).filter((i) => i.status !== 'cancelled')
  const wanted = new Map<string, bigint>()
  for (const l of input.lines) wanted.set(l.variantId, (wanted.get(l.variantId) ?? 0n) + parse(l.qty, QTY))
  for (const [variantId, qty] of wanted) {
    if (qty === 0n) continue
    const own = inspections.filter((i) => i.variant_id === variantId)
    // Olay henüz işlenmemişse muayene de yoktur; plan doğrudan sorulur.
    if (!own.length) {
      const plan = await findPlan(deps, { trigger: 'delivery', variantId })
      if (plan?.blocks_shipment === 1) return __('Çıkış kontrolü bekleniyor: {code} planının muayenesi sonuçlanmadan sevk edilemez.', { code: plan.code })
      continue
    }
    if (!own.some((i) => i.blocks_shipment === 1)) continue
    const waiting = own.find((i) => WAITING.includes(i.status))
    if (waiting) return __('Çıkış kontrolü bekleniyor: {number} muayenesi sonuçlanmadan sevk edilemez.', { number: waiting.number })
    const accepted = own.reduce((sum, i: InspectionRow) => sum + parse(i.qty_accepted ?? '0', QTY), 0n)
    if (qty > accepted) return __('{number} muayenesinde kabul edilenden fazlası sevk edilemez.', { number: own.map((i) => i.number).join(', ') })
  }
  return null
}

export function planMatchQueryHandlers(deps: QualityDeps) {
  const receipt: QueryHandlerRegistration<{ readonly variantId: string; readonly supplierId: string | null }, boolean> = {
    query: NeedsReceiptInspection,
    access: INTERNAL,
    handle: async (input) => !!(await findPlan(deps, { trigger: 'receipt', ...input })),
  }
  const shipment: QueryHandlerRegistration<ShipmentInput, string | null> = {
    query: FindShipmentHold,
    access: INTERNAL,
    handle: (input) => holdOf(deps, input),
  }
  const defaults: QueryHandlerRegistration<Record<string, never>, { readonly defaultSampling: PlanSampling; readonly blockShipment: boolean }> = {
    query: GetPlanDefaults,
    access: { permission: 'quality.plan.create' },
    async handle() {
      const { defaultSampling, blockShipment } = await loadSettings(deps.t.settings)
      return { defaultSampling, blockShipment }
    },
  }
  return [receipt, shipment, defaults]
}
