/** Yeniden sipariş kuralları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ReorderRuleDto } from './reorder-rule.ts'

/** İzin: stock.reorder-rule.export. Bütün kayıtlar. */
export const ExportReorderRules = defineQuery<Record<string, never>, ReorderRuleDto[]>('stock.export-reorder-rules.v1')
