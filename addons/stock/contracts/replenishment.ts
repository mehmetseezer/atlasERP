/** Yeniden sipariş kurallarından ikmal önerisi (Modül Kitapçığı stock, iş kuralı 12). */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { ReorderRuleRoute } from './reorder-rule.ts'

export interface ReplenishmentRowDto {
  readonly ruleId: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly uomCode: string
  readonly warehouseId: string
  readonly warehouseCode: string
  readonly route: ReorderRuleRoute
  readonly minQty: string
  readonly maxQty: string
  /** Karantina ve bloke hariç eldeki */
  readonly onHand: string
  /** Açık kabul, transfer ve onaya gönderilmiş satın alma belgeleri */
  readonly incoming: string
  /** Açık sevk emirleri ve rezervasyonlar */
  readonly outgoing: string
  /** onHand + incoming − outgoing */
  readonly projected: string
  /** Önerilen miktar; ihtiyaç yoksa '0.000' */
  readonly suggested: string
}

/** İzin: stock.reorder-rule.read. Etkin kuralların bugünkü durumu. */
export const ListReplenishment = defineQuery<{ readonly warehouseId?: string }, ReplenishmentRowDto[]>('stock.list-replenishment.v1')
/**
 * İzin: stock.order.request. İhtiyacı olan kurallar için `stock.reorder-suggested.v1` yayımlar; satın alma taslak
 * talep/sipariş, üretim planlanan iş emri açar ya da öncekini günceller. `ruleIds` verilmezse hepsi.
 */
export const RunReplenishment = defineCommand<{ readonly ruleIds?: readonly string[] }, { readonly suggested: number }>('stock.run-replenishment.v1')
