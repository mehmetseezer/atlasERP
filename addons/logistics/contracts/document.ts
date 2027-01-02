/** Belgeler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kime ait seçenekleri */
export const DocumentOwnerOptions = translated([
  { value: 'company', label: 'Şirketimiz' },
  { value: 'vehicle', label: 'Kendi aracımız' },
  { value: 'driver', label: 'Kendi sürücümüz' },
  { value: 'carrier', label: 'Nakliyeci' },
  { value: 'carrier_vehicle', label: 'Dış araç' },
  { value: 'carrier_driver', label: 'Dış şoför' },
] as const)
export type DocumentOwner = (typeof DocumentOwnerOptions)[number]['value']

/** Belge seçenekleri */
export const DocumentTypeOptions = translated([
  { value: 'licence', label: 'Yetki belgesi' },
  { value: 'vehicle_card', label: 'Taşıt kartı' },
  { value: 'registration', label: 'Ruhsat' },
  { value: 'inspection', label: 'Muayene' },
  { value: 'traffic_insurance', label: 'Trafik sigortası' },
  { value: 'casco', label: 'Kasko' },
  { value: 'cargo_insurance', label: 'Yük (taşıyıcı sorumluluk) sigortası' },
  { value: 'driving_licence', label: 'Ehliyet' },
  { value: 'src', label: 'SRC belgesi' },
  { value: 'psychotechnic', label: 'Psikoteknik' },
  { value: 'src5', label: 'SRC5 (tehlikeli madde) belgesi' },
  { value: 'adr_vehicle', label: 'Tehlikeli madde taşıt uygunluk belgesi' },
  { value: 'adr_insurance', label: 'Tehlikeli maddeler sorumluluk sigortası' },
  { value: 'lease', label: 'Araç kira sözleşmesi' },
  { value: 'tax_plate', label: 'Vergi levhası' },
  { value: 'contract', label: 'Sözleşme' },
  { value: 'other', label: 'Diğer' },
] as const)
export type DocumentType = (typeof DocumentTypeOptions)[number]['value']

export interface DocumentDto {
  readonly id: string
  readonly number: string
  readonly owner: DocumentOwner
  readonly carrierId: string | null
  readonly carrierVehicleId: string | null
  readonly carrierDriverId: string | null
  readonly vehicleId: string | null
  readonly driverId: string | null
  readonly type: DocumentType
  readonly title: string
  readonly documentNo: string
  readonly validFrom: string | null
  readonly validTo: string | null
  readonly responsibleId: string
  readonly notes: string
  readonly status: DocumentStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DocumentInput {
  readonly owner: DocumentOwner
  readonly carrierId?: string
  readonly carrierVehicleId?: string
  readonly carrierDriverId?: string
  readonly vehicleId?: string
  readonly driverId?: string
  readonly type: DocumentType
  readonly title?: string
  readonly documentNo?: string
  readonly validFrom?: string
  readonly validTo?: string
  readonly responsibleId: string
  readonly notes?: string
}

/** İzin: logistics.document.read */
export const ListDocuments = defineQuery<Record<string, never>, DocumentDto[]>('logistics.list-documents.v1')
/** İzin: logistics.document.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageDocuments = defineQuery<{ readonly grid: PageRequest }, PageResult<DocumentDto>>('logistics.page-documents.v1')
/** İzin: logistics.document.read */
export const GetDocument = defineQuery<{ readonly id: string }, DocumentDto>('logistics.get-document.v1')
/** İzin: logistics.document.create */
export const CreateDocument = defineCommand<DocumentInput, DocumentDto>('logistics.create-document.v1')
/** İzin: logistics.document.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateDocument = defineCommand<
  DocumentInput & { readonly id: string; readonly version: number },
  DocumentDto
>('logistics.update-document.v1')
/** İzin: logistics.document.delete */
export const DeleteDocument = defineCommand<{ readonly id: string }, void>('logistics.delete-document.v1')

export type DocumentStatus = 'current' | 'replaced'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const DocumentMachine = translated({
  initial: 'current',
  states: [
    { id: 'current', label: 'Geçerli belge', tone: 'success' },
    { id: 'replaced', label: 'Yenilendi', aside: true },
  ],
  transitions: [
    { id: 'replace', label: 'Yenilendi işaretle', from: ['current'], to: 'replaced', group: 'Süreç' },
  ],
} as const satisfies {
  initial: DocumentStatus
  states: ReadonlyArray<{ id: DocumentStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly DocumentStatus[]; to: DocumentStatus; group: string }>
})

/** İzin: logistics.document.replace. Yenilendi işaretle: current → replaced */
export const ReplaceDocument = defineCommand<{ readonly id: string; readonly version: number }, DocumentDto>(
  'logistics.replace-document.v1'
)
/** İzin: logistics.document.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListDocumentLinkChoices = defineQuery<
  { readonly source: 'fleetVehicle' | 'fleetDriver' | 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('logistics.list-document-link-choices.v1')
export interface DocumentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: logistics.document.read. Kaydın geçmişi, en yeni önce. */
export const GetDocumentTimeline = defineQuery<{ readonly id: string }, DocumentTimelineItem[]>('logistics.get-document-timeline.v1')
