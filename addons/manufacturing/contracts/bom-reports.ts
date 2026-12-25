/** Ürün reçeteleri: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { BomDto } from './bom.ts'

/** İzin: manufacturing.bom.export. Bütün kayıtlar. */
export const ExportBoms = defineQuery<Record<string, never>, BomDto[]>('manufacturing.export-boms.v1')
