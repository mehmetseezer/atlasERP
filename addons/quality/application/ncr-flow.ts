/** Uygunsuzluk düğmelerinin kuralları (iş kuralı 7): karantinadaki malın akıbeti ve DÖF bağlantısı. */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { HoldNcr, type NcrDto } from '../contracts/index.ts'
import type { QualityDeps } from './deps.ts'
import { moveGoods } from './goods.ts'
import type { NcrRow } from './rows.ts'

const sourceOf = (row: NcrRow) => ({ type: 'quality.ncr', id: row.id, no: row.number }) as const
const goodsOf = (row: NcrRow) => ({ variantId: row.variant_id ?? '', warehouseId: row.warehouse_id, qty: row.qty ?? '0', lotNo: row.lot_no, serials: row.serials })

/**
 * Hurda ve sapma onayı kararı malı hemen hareket ettirir. İade satın almada açılan iade belgesiyle karantinadan çıkar.
 * Yeniden işlenen mal, uygunsuzluk kapanırken stoka bırakılır.
 */
export async function applyNcrStep(deps: QualityDeps, ctx: HandlerContext, step: 'review' | 'disposition' | 'close', row: NcrRow): Promise<Partial<NcrRow>> {
  if (step === 'disposition') {
    if (row.disposition === 'use_as_is' && !row.disposition_note.trim()) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'dispositionNote', message: __('sapma onayının gerekçesini yazın') }])
    if (row.held !== 1 || (row.disposition !== 'scrap' && row.disposition !== 'use_as_is')) return {}
    const value = await moveGoods(deps, ctx, row.disposition === 'scrap' ? 'scrap' : 'release', sourceOf(row), goodsOf(row))
    return { held: 0, ...(value !== undefined ? { cost: value } : {}) }
  }
  if (step === 'close') {
    if (row.held === 1 && row.disposition === 'rework') await moveGoods(deps, ctx, 'release', sourceOf(row), goodsOf(row))
    return { held: 0, closed_on: localDate(ctx.now()) }
  }
  return {}
}

/** Muayeneden gelen uygunsuzluğun malı muayene kararıdır; karantinadaki malın bilgisi de değiştirilemez. */
export function assertSameGoods(before: NcrRow, next: Pick<NcrRow, 'variant_id' | 'lot_no' | 'qty' | 'supplier_id' | 'source_type' | 'source_ref'>): void {
  if (!before.inspection_id && before.held !== 1) return
  const labels = { variant_id: 'variantId', lot_no: 'lotNo', qty: 'qty', supplier_id: 'supplierId', source_type: 'sourceType', source_ref: 'sourceRef' } as const
  const issues = (Object.keys(labels) as Array<keyof typeof labels>).filter((k) => next[k] !== before[k]).map((k) => ({ path: labels[k], message: before.inspection_id ? __('muayeneden gelir, değiştirilemez') : __('mal karantinadayken değiştirilemez') }))
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

export function holdNcrHandler(deps: QualityDeps, toDto: (row: NcrRow) => NcrDto): CommandHandlerRegistration<{ readonly id: string; readonly warehouseId?: string }, NcrDto> {
  return {
    command: HoldNcr,
    access: { permission: 'quality.ncr.disposition' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const warehouseId = r.text('warehouseId', { pattern: ID }) || undefined
      r.done()
      return { id, ...(warehouseId ? { warehouseId } : {}) }
    },
    async handle(input, ctx) {
      const row = await deps.t.ncrs.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Uygunsuzluk bulunamadı.'))
      if (row.held === 1) throw new ConflictError(__('Mal zaten karantinada.'))
      if (row.status !== 'open' && row.status !== 'under_review') throw new ConflictError(__('Karar verildikten sonra mal karantinaya alınmaz.'))
      if (!row.variant_id || !row.qty) throw new ConflictError(__('Karantina için ürün ve miktar girilmeli.'))
      const next = { ...row, warehouse_id: row.warehouse_id || (input.warehouseId ?? '') }
      await moveGoods(deps, ctx, 'hold', sourceOf(row), goodsOf(next))
      const patch = { held: 1, warehouse_id: next.warehouse_id, updated_at: ctx.now().toISOString() }
      const version = await deps.t.ncrs.updateVersioned({ id: row.id }, row.version, patch)
      ctx.audit.resource('quality.ncr', row.id, { held: { before: false, after: true } })
      return toDto({ ...row, ...patch, version })
    },
  }
}
