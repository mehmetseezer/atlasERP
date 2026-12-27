/** Planlama kuralları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tedarik şekli seçenekleri */
export const PlanningRuleProcurementOptions = translated([
  { value: 'auto', label: 'Otomatik' },
  { value: 'produce', label: 'Üretim' },
  { value: 'buy', label: 'Satın alma' },
] as const)
export type PlanningRuleProcurement = (typeof PlanningRuleProcurementOptions)[number]['value']

/** Parti kuralı seçenekleri */
export const PlanningRuleMethodOptions = translated([
  { value: 'lot_for_lot', label: 'İhtiyaç kadar' },
  { value: 'fixed', label: 'Sabit miktar' },
  { value: 'period', label: 'Dönemlik birleştirme' },
  { value: 'min_max', label: 'En az / en çok seviye' },
  { value: 'manual', label: 'Elle planlanır' },
] as const)
export type PlanningRuleMethod = (typeof PlanningRuleMethodOptions)[number]['value']

export interface PlanningRuleDto {
  readonly id: string
  readonly variantId: string
  readonly warehouseId: string | null
  readonly procurement: PlanningRuleProcurement
  readonly method: PlanningRuleMethod
  readonly fixedQty: string | null
  readonly periodDays: number | null
  readonly minQty: string | null
  readonly multipleQty: string | null
  readonly maxQty: string | null
  readonly safetyStock: string | null
  readonly maxStock: string | null
  readonly leadDays: number | null
  readonly marginDays: number | null
  readonly active: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface PlanningRuleInput {
  readonly variantId: string
  readonly warehouseId?: string
  readonly procurement: PlanningRuleProcurement
  readonly method: PlanningRuleMethod
  readonly fixedQty?: string
  readonly periodDays?: number
  readonly minQty?: string
  readonly multipleQty?: string
  readonly maxQty?: string
  readonly safetyStock?: string
  readonly maxStock?: string
  readonly leadDays?: number
  readonly marginDays?: number
  readonly active?: boolean
  readonly notes?: string
}

/** İzin: manufacturing.planning-rule.read */
export const ListPlanningRules = defineQuery<Record<string, never>, PlanningRuleDto[]>('manufacturing.list-planning-rules.v1')
/** İzin: manufacturing.planning-rule.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePlanningRules = defineQuery<{ readonly grid: PageRequest }, PageResult<PlanningRuleDto>>('manufacturing.page-planning-rules.v1')
/** İzin: manufacturing.planning-rule.read */
export const GetPlanningRule = defineQuery<{ readonly id: string }, PlanningRuleDto>('manufacturing.get-planning-rule.v1')
/** İzin: manufacturing.planning-rule.create */
export const CreatePlanningRule = defineCommand<PlanningRuleInput, PlanningRuleDto>('manufacturing.create-planning-rule.v1')
/** İzin: manufacturing.planning-rule.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdatePlanningRule = defineCommand<
  PlanningRuleInput & { readonly id: string; readonly version: number },
  PlanningRuleDto
>('manufacturing.update-planning-rule.v1')
/** İzin: manufacturing.planning-rule.delete */
export const DeletePlanningRule = defineCommand<{ readonly id: string }, void>('manufacturing.delete-planning-rule.v1')
/** İzin: manufacturing.planning-rule.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListPlanningRuleLinkChoices = defineQuery<
  { readonly source: 'productVariant' | 'stockWarehouse' },
  Array<{ readonly value: string; readonly label: string }>
>('manufacturing.list-planning-rule-link-choices.v1')
