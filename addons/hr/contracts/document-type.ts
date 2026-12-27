/** Belge türleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery } from '@atlas/sdk'

/** Kimden istenir seçenekleri */
export const DocumentTypeRequirementOptions = translated([
  { value: 'all', label: 'Bütün personelden' },
  { value: 'positions', label: 'Belirli pozisyonlardan' },
  { value: 'optional', label: 'İsteğe bağlı' },
] as const)
export type DocumentTypeRequirement = (typeof DocumentTypeRequirementOptions)[number]['value']

export interface DocumentTypeDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly requirement: DocumentTypeRequirement
  readonly validityMonths: number | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DocumentTypeInput {
  readonly code: string
  readonly name: string
  readonly requirement: DocumentTypeRequirement
  readonly validityMonths?: number
  readonly active?: boolean
}

/** İzin: hr.document-type.read */
export const ListDocumentTypes = defineQuery<Record<string, never>, DocumentTypeDto[]>('hr.list-document-types.v1')
/** İzin: hr.document-type.read */
export const GetDocumentType = defineQuery<{ readonly id: string }, DocumentTypeDto>('hr.get-document-type.v1')
/** İzin: hr.document-type.create */
export const CreateDocumentType = defineCommand<DocumentTypeInput, DocumentTypeDto>('hr.create-document-type.v1')
/** İzin: hr.document-type.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateDocumentType = defineCommand<
  DocumentTypeInput & { readonly id: string; readonly version: number },
  DocumentTypeDto
>('hr.update-document-type.v1')
/** İzin: hr.document-type.delete */
export const DeleteDocumentType = defineCommand<{ readonly id: string }, void>('hr.delete-document-type.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultDocumentTypes: readonly DocumentTypeInput[] = translated([
  { code: 'KIMLIK', name: 'Kimlik fotokopisi', requirement: 'all', active: true },
  { code: 'SOZLESME', name: 'İş sözleşmesi', requirement: 'all', active: true },
  { code: 'SGK-GIRIS', name: 'SGK işe giriş bildirgesi', requirement: 'all', active: true },
  { code: 'SAGLIK', name: 'İşe giriş ve periyodik muayene formu', requirement: 'all', active: true },
  { code: 'ISG', name: 'İş güvenliği eğitim belgesi', requirement: 'all', active: true },
  { code: 'KVKK', name: 'KVKK aydınlatma metni', requirement: 'all', active: true },
  { code: 'DIPLOMA', name: 'Diploma', requirement: 'optional', active: true },
  { code: 'ADLI-SICIL', name: 'Adli sicil kaydı', requirement: 'optional', active: true },
  { code: 'EHLIYET', name: 'Sürücü belgesi', requirement: 'positions', active: true },
  { code: 'SRC', name: 'SRC belgesi', requirement: 'positions', active: true },
  { code: 'PSIKOTEKNIK', name: 'Psikoteknik belgesi', requirement: 'positions', validityMonths: 60, active: true },
  { code: 'MYK', name: 'Mesleki yeterlilik belgesi', requirement: 'positions', validityMonths: 60, active: true },
])
/** İzin: hr.document-type.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultDocumentTypes = defineCommand<Record<string, never>, { readonly added: number }>('hr.load-default-document-types.v1')
/** Belge türü ekranında başka modüllerin paneli. */
export const DocumentTypePanel = definePanelSlot<{ readonly documentTypeId: string }>(
  'hr.document-type-panel'
)
