/** Personel belgeleri: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { EmployeeDocumentDto } from './employee-document.ts'

/** İzin: hr.employee-document.export. Bütün kayıtlar. */
export const ExportEmployeeDocuments = defineQuery<Record<string, never>, EmployeeDocumentDto[]>('hr.export-employee-documents.v1')
