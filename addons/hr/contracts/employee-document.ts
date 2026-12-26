/** Personel belgeleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

export interface EmployeeDocumentDto {
  readonly id: string
  readonly number: string
  readonly employeeId: string
  readonly typeId: string
  readonly documentNo: string
  readonly issuedOn: string
  readonly validUntil: string | null
  readonly responsibleUserId: string | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface EmployeeDocumentInput {
  readonly employeeId: string
  readonly typeId: string
  readonly documentNo?: string
  readonly issuedOn: string
  readonly validUntil?: string
  readonly responsibleUserId?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: hr.employee-document.read */
export const ListEmployeeDocuments = defineQuery<Record<string, never>, EmployeeDocumentDto[]>('hr.list-employee-documents.v1')
/** İzin: hr.employee-document.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageEmployeeDocuments = defineQuery<{ readonly grid: PageRequest }, PageResult<EmployeeDocumentDto>>('hr.page-employee-documents.v1')
/** İzin: hr.employee-document.read */
export const GetEmployeeDocument = defineQuery<{ readonly id: string }, EmployeeDocumentDto>('hr.get-employee-document.v1')
/** İzin: hr.employee-document.create */
export const CreateEmployeeDocument = defineCommand<EmployeeDocumentInput, EmployeeDocumentDto>('hr.create-employee-document.v1')
/** İzin: hr.employee-document.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateEmployeeDocument = defineCommand<
  EmployeeDocumentInput & { readonly id: string; readonly version: number },
  EmployeeDocumentDto
>('hr.update-employee-document.v1')
/** İzin: hr.employee-document.delete */
export const DeleteEmployeeDocument = defineCommand<{ readonly id: string }, void>('hr.delete-employee-document.v1')
/** İzin: hr.employee-document.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListEmployeeDocumentLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('hr.list-employee-document-link-choices.v1')
export interface EmployeeDocumentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: hr.employee-document.read. Kaydın geçmişi, en yeni önce. */
export const GetEmployeeDocumentTimeline = defineQuery<{ readonly id: string }, EmployeeDocumentTimelineItem[]>('hr.get-employee-document-timeline.v1')
/** İzin: hr.employee-document.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetEmployeeDocumentCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'hr.get-employee-document-custom-fields.v1'
)
