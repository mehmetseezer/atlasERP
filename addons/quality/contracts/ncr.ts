/** Uygunsuzluklar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kaynak seçenekleri */
export const NcrSourceTypeOptions = translated([
  { value: 'supplier', label: 'Tedarikçi' },
  { value: 'production', label: 'Üretim' },
  { value: 'customer', label: 'Müşteri şikâyeti' },
  { value: 'internal', label: 'İç denetim' },
] as const)
export type NcrSourceType = (typeof NcrSourceTypeOptions)[number]['value']

/** Önem seçenekleri */
export const NcrSeverityOptions = translated([
  { value: 'minor', label: 'Küçük' },
  { value: 'major', label: 'Büyük' },
  { value: 'critical', label: 'Kritik' },
] as const)
export type NcrSeverity = (typeof NcrSeverityOptions)[number]['value']

/** Karar seçenekleri */
export const NcrDispositionOptions = translated([
  { value: 'return', label: 'İade' },
  { value: 'rework', label: 'Yeniden işleme' },
  { value: 'scrap', label: 'Hurda' },
  { value: 'use_as_is', label: 'Sapma onayıyla kullanım' },
] as const)
export type NcrDisposition = (typeof NcrDispositionOptions)[number]['value']

export interface NcrDto {
  readonly id: string
  readonly number: string
  readonly subject: string
  readonly sourceType: NcrSourceType
  readonly sourceRef: string
  readonly typeId: string | null
  readonly severity: NcrSeverity
  readonly variantId: string | null
  readonly lotNo: string
  readonly qty: string | null
  readonly supplierId: string | null
  readonly customerId: string | null
  readonly responsibleId: string | null
  readonly capaId: string | null
  readonly description: string
  readonly inspectionId: string | null
  readonly warehouseId: string
  readonly held: boolean
  readonly serials: string
  readonly disposition: NcrDisposition | null
  readonly dispositionNote: string
  readonly cost: string | null
  readonly closedOn: string | null
  readonly status: NcrStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface NcrInput {
  readonly subject: string
  readonly sourceType: NcrSourceType
  readonly sourceRef?: string
  readonly typeId?: string
  readonly severity: NcrSeverity
  readonly variantId?: string
  readonly lotNo?: string
  readonly qty?: string
  readonly supplierId?: string
  readonly customerId?: string
  readonly responsibleId?: string
  readonly capaId?: string
  readonly description?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: quality.ncr.read */
export const ListNcrs = defineQuery<Record<string, never>, NcrDto[]>('quality.list-ncrs.v1')
/** İzin: quality.ncr.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageNcrs = defineQuery<{ readonly grid: PageRequest }, PageResult<NcrDto>>('quality.page-ncrs.v1')
/** İzin: quality.ncr.read */
export const GetNcr = defineQuery<{ readonly id: string }, NcrDto>('quality.get-ncr.v1')
/** İzin: quality.ncr.create */
export const CreateNcr = defineCommand<NcrInput, NcrDto>('quality.create-ncr.v1')
/** İzin: quality.ncr.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateNcr = defineCommand<
  NcrInput & { readonly id: string; readonly version: number },
  NcrDto
>('quality.update-ncr.v1')
/** İzin: quality.ncr.delete */
export const DeleteNcr = defineCommand<{ readonly id: string }, void>('quality.delete-ncr.v1')

export type NcrStatus = 'open' | 'under_review' | 'dispositioned' | 'closed'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const NcrMachine = translated({
  initial: 'open',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['open', 'under_review'],
  states: [
    { id: 'open', label: 'Açık', tone: 'warning' },
    { id: 'under_review', label: 'İnceleniyor', tone: 'info' },
    { id: 'dispositioned', label: 'Karar verildi', tone: 'info' },
    { id: 'closed', label: 'Kapandı', tone: 'success' },
  ],
  transitions: [
    { id: 'review', label: 'İncelemeye al', from: ['open'], to: 'under_review', group: 'Süreç' },
    { id: 'disposition', label: 'Karar ver', from: ['under_review'], to: 'dispositioned', group: 'Süreç' },
    { id: 'close', label: 'Kapat', from: ['dispositioned'], to: 'closed', group: 'Süreç' },
  ],
} as const satisfies {
  initial: NcrStatus
  editable: readonly NcrStatus[]
  states: ReadonlyArray<{ id: NcrStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly NcrStatus[]; to: NcrStatus; group: string }>
})

/** İzin: quality.ncr.review. İncelemeye al: open → under_review */
export const ReviewNcr = defineCommand<{ readonly id: string; readonly version: number }, NcrDto>(
  'quality.review-ncr.v1'
)

/** İzin: quality.ncr.disposition. Karar ver: under_review → dispositioned */
export const DispositionNcr = defineCommand<{ readonly id: string; readonly version: number; readonly disposition: NcrDisposition; readonly dispositionNote?: string }, NcrDto>(
  'quality.disposition-ncr.v1'
)

/** İzin: quality.ncr.close. Kapat: dispositioned → closed */
export const CloseNcr = defineCommand<{ readonly id: string; readonly version: number; readonly cost?: string }, NcrDto>(
  'quality.close-ncr.v1'
)
/** İzin: quality.ncr.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListNcrLinkChoices = defineQuery<
  { readonly source: 'productVariant' | 'contactsPartner' | 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('quality.list-ncr-link-choices.v1')
export interface NcrTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: quality.ncr.read. Kaydın geçmişi, en yeni önce. */
export const GetNcrTimeline = defineQuery<{ readonly id: string }, NcrTimelineItem[]>('quality.get-ncr-timeline.v1')
/** İzin: quality.ncr.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetNcrCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'quality.get-ncr-custom-fields.v1'
)
