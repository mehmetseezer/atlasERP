/** Belgeler: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { DocumentDto } from './document.ts'

/** İzin: logistics.document.export. Bütün kayıtlar. */
export const ExportDocuments = defineQuery<Record<string, never>, DocumentDto[]>('logistics.export-documents.v1')
