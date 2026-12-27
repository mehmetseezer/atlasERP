/** Yeniden sipariş kuralları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Temin yolu seçenekleri */
export const ReorderRuleRouteOptions = translated([
  { value: 'buy', label: 'Satın alma' },
  { value: 'manufacture', label: 'Üretim' },
] as const)
export type ReorderRuleRoute = (typeof ReorderRuleRouteOptions)[number]['value']

export interface ReorderRuleDto {
  readonly id: string
  readonly variantId: string
  readonly warehouseId: string
  readonly minQty: string
  readonly maxQty: string
  readonly multipleQty: string | null
  readonly route: ReorderRuleRoute
  readonly leadDays: number | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ReorderRuleInput {
  readonly variantId: string
  readonly warehouseId: string
  readonly minQty: string
  readonly maxQty: string
  readonly multipleQty?: string
  readonly route: ReorderRuleRoute
  readonly leadDays?: number
  readonly active?: boolean
}

/** İzin: stock.reorder-rule.read */
export const ListReorderRules = defineQuery<Record<string, never>, ReorderRuleDto[]>('stock.list-reorder-rules.v1')
/** İzin: stock.reorder-rule.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageReorderRules = defineQuery<{ readonly grid: PageRequest }, PageResult<ReorderRuleDto>>('stock.page-reorder-rules.v1')
/** İzin: stock.reorder-rule.read */
export const GetReorderRule = defineQuery<{ readonly id: string }, ReorderRuleDto>('stock.get-reorder-rule.v1')
/** İzin: stock.reorder-rule.create */
export const CreateReorderRule = defineCommand<ReorderRuleInput, ReorderRuleDto>('stock.create-reorder-rule.v1')
/** İzin: stock.reorder-rule.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateReorderRule = defineCommand<
  ReorderRuleInput & { readonly id: string; readonly version: number },
  ReorderRuleDto
>('stock.update-reorder-rule.v1')
/** İzin: stock.reorder-rule.delete */
export const DeleteReorderRule = defineCommand<{ readonly id: string }, void>('stock.delete-reorder-rule.v1')
/** İzin: stock.reorder-rule.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListReorderRuleLinkChoices = defineQuery<
  { readonly source: 'productVariant' },
  Array<{ readonly value: string; readonly label: string }>
>('stock.list-reorder-rule-link-choices.v1')
