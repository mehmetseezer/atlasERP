/** Satış hedefleri: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { TargetDto } from './target.ts'

/** İzin: sales.target.export. Bütün kayıtlar. */
export const ExportTargets = defineQuery<Record<string, never>, TargetDto[]>('sales.export-targets.v1')
