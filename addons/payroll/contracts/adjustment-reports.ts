/** Değişken girişler: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { AdjustmentDto } from './adjustment.ts'

/** İzin: payroll.adjustment.export. Bütün kayıtlar. */
export const ExportAdjustments = defineQuery<Record<string, never>, AdjustmentDto[]>('payroll.export-adjustments.v1')
