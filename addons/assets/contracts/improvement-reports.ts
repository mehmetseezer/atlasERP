/** Değer artışları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ImprovementDto } from './improvement.ts'

/** İzin: assets.improvement.export. Bütün kayıtlar. */
export const ExportImprovements = defineQuery<Record<string, never>, ImprovementDto[]>('assets.export-improvements.v1')
