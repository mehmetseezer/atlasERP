/** Avanslar: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { AdvanceDto } from './advance.ts'

/** İzin: payroll.advance.export. Bütün kayıtlar. */
export const ExportAdvances = defineQuery<Record<string, never>, AdvanceDto[]>('payroll.export-advances.v1')
