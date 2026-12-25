/** DÖF aksiyonları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { CapaActionDto } from './capa-action.ts'

/** İzin: quality.capa-action.export. Bütün kayıtlar. */
export const ExportCapaActions = defineQuery<Record<string, never>, CapaActionDto[]>('quality.export-capa-actions.v1')
