/** Belge zorunlulukları sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface DocumentRequirementDto {
  readonly id: string
  readonly typeId: string
  readonly positionId: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DocumentRequirementInput {
  readonly typeId: string
  readonly positionId: string
}

/** İzin: hr.document-requirement.read */
export const ListDocumentRequirements = defineQuery<Record<string, never>, DocumentRequirementDto[]>('hr.list-document-requirements.v1')
/** İzin: hr.document-requirement.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageDocumentRequirements = defineQuery<{ readonly grid: PageRequest }, PageResult<DocumentRequirementDto>>('hr.page-document-requirements.v1')
/** İzin: hr.document-requirement.read */
export const GetDocumentRequirement = defineQuery<{ readonly id: string }, DocumentRequirementDto>('hr.get-document-requirement.v1')
/** İzin: hr.document-requirement.create */
export const CreateDocumentRequirement = defineCommand<DocumentRequirementInput, DocumentRequirementDto>('hr.create-document-requirement.v1')
/** İzin: hr.document-requirement.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateDocumentRequirement = defineCommand<
  DocumentRequirementInput & { readonly id: string; readonly version: number },
  DocumentRequirementDto
>('hr.update-document-requirement.v1')
/** İzin: hr.document-requirement.delete */
export const DeleteDocumentRequirement = defineCommand<{ readonly id: string }, void>('hr.delete-document-requirement.v1')
