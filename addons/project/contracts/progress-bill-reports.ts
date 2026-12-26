/** Hakedişler: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ProgressBillDto } from './progress-bill.ts'

/** İzin: project.progress-bill.export. Bütün kayıtlar. */
export const ExportProgressBills = defineQuery<Record<string, never>, ProgressBillDto[]>('project.export-progress-bills.v1')
