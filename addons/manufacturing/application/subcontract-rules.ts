/** Fason operasyonun malzemesi ve hizmeti (ADR-0020); serbest bırakma, kapanış ve fason komutları buradan geçer. */
import { ValidationError, __ } from '@atlas/kernel'
import { COST, QTY, format, max, parse } from '../domain/decimal.ts'
import { amountOf } from '../domain/planning.ts'
import type { ProductionDeps, SourceDocument } from './ports.ts'
import type { WoMaterialRow, WoOperationRow } from './production-rows.ts'
import type { WorkOrderRow } from './rows.ts'

export type SubcontractOperation = WoOperationRow & { supplier_id: string }
export const isSubcontract = (op: WoOperationRow): op is SubcontractOperation => op.supplier_id !== null
const qty = (v: string) => parse(v, QTY)

/** Stok ve satın almadaki kaynak: iş emri değil, operasyon */
export const subcontractRef = (wo: WorkOrderRow, op: WoOperationRow): SourceDocument => ({ type: 'manufacturing.subcontract', id: op.id, no: wo.number })
export const materialsFor = (materials: readonly WoMaterialRow[], op: WoOperationRow) => materials.filter((m) => m.operation_no === op.sequence)

/** Sevk ve iade hareketlerinden fasoncudaki miktarı yeniden hesaplar; olayın tekrarı sonucu değiştirmez. */
export async function refreshMaterials(deps: ProductionDeps, wo: WorkOrderRow, op: WoOperationRow, materials: readonly WoMaterialRow[]): Promise<void> {
  const known = await deps.stock.subcontractMaterials(subcontractRef(wo, op))
  for (const m of materialsFor(materials, op)) {
    const now = known.get(m.id) ?? { shipping: '0', delivered: '0' }
    await deps.t.woMaterials.update(
      { id: m.id },
      { qty_shipping: format(qty(now.shipping), QTY), qty_at_vendor: format(max(qty(now.delivered) - qty(m.qty_consumed), 0n), QTY) }
    )
  }
}

/** Hizmet ihtiyacının son durumunu satın almaya iletir. */
export const reportService = (deps: ProductionDeps, wo: WorkOrderRow, op: SubcontractOperation, received: bigint, cancelled = false): Promise<void> =>
  deps.stock.requestService({
    source: subcontractRef(wo, op),
    warehouseId: wo.warehouse_id,
    partnerId: op.supplier_id,
    serviceVariantId: op.service_variant_id!,
    qty: wo.qty_planned,
    qtyReceived: format(received, QTY),
    cancelled,
    ...(wo.planned_end ? { neededBy: wo.planned_end } : {}),
  })

/** Siparişteki fiyat, serbest bırakırken alınan fiyatın yerine geçer; hizmet tutarı (ölçek 2) döner. */
export async function settleServices(deps: ProductionDeps, operations: readonly WoOperationRow[]): Promise<bigint> {
  const jobs = operations.filter(isSubcontract)
  if (!jobs.length) return 0n
  const ordered = new Map((await deps.stock.services(jobs.map((o) => o.id), [])).orders.map((o) => [o.sourceId, o.unitCost]))
  let total = 0n
  for (const op of jobs) {
    const unitCost = ordered.get(op.id) || op.service_unit_cost
    if (unitCost !== op.service_unit_cost) await deps.t.woOperations.update({ id: op.id }, { service_unit_cost: unitCost })
    total += serviceCost(op.qty_done, unitCost)
  }
  return total
}
export const serviceCost = (done: string, unitCost: string): bigint => amountOf(qty(done), parse(unitCost, COST))

/** Mamul, fasondan dönen miktardan fazla bildirilemez. */
export function assertReturned(operations: readonly WoOperationRow[], output: bigint, show: (v: bigint) => string): void {
  for (const op of operations.filter(isSubcontract)) {
    const back = qty(op.qty_done) + qty(op.qty_scrap)
    if (output > back) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'qty', message: __('"{name}" fasondan {back} döndü; önce kalanı teslim alın', { name: op.name, back: show(back) }) }])
  }
}

/** Kapanıştan ve iptalden önce fasoncudaki malzemenin hesabı kapanmalı; doğrulanmamış sevk emirleri iptal edilir. */
export async function clearVendor(deps: ProductionDeps, wo: WorkOrderRow, operations: readonly WoOperationRow[], materials: readonly WoMaterialRow[]): Promise<void> {
  for (const op of operations.filter(isSubcontract)) {
    const own = materialsFor(materials, op)
    if (own.some((m) => qty(m.qty_at_vendor) > 0n))
      throw new ValidationError(__('"{name}" fasonunda malzeme duruyor; Fason bölümünden geri alın ya da kullanıldıysa tüketin.', { name: op.name }), [])
    if (!own.some((m) => qty(m.qty_shipping) > 0n)) continue
    await deps.stock.cancelShipments(subcontractRef(wo, op))
    for (const m of own) await deps.t.woMaterials.update({ id: m.id }, { qty_shipping: format(0n, QTY) })
  }
}
