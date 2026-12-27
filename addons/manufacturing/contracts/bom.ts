/** Ürün reçeteleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'
import type { BomLineDto, BomLineInput } from './bom-line.ts'

/** Tür seçenekleri */
export const BomKindOptions = translated([
  { value: 'normal', label: 'Normal' },
  { value: 'phantom', label: 'Fantom (iş emrinde açılır)' },
] as const)
export type BomKind = (typeof BomKindOptions)[number]['value']

export interface BomDto {
  readonly id: string
  readonly code: string
  readonly variantId: string
  readonly revision: string
  readonly kind: BomKind
  readonly qty: string
  readonly routingId: string | null
  readonly validFrom: string | null
  readonly validTo: string | null
  readonly isDefault: boolean
  readonly notes: string
  readonly status: BomStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface BomInput {
  readonly code: string
  readonly variantId: string
  readonly revision: string
  readonly kind: BomKind
  readonly qty: string
  readonly routingId?: string
  readonly validFrom?: string
  readonly validTo?: string
  readonly isDefault?: boolean
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** Satırlarıyla birlikte kayıt */
export interface BomDetailDto extends BomDto {
  readonly lines: readonly BomLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface BomDocumentInput extends BomInput {
  readonly lines: readonly BomLineInput[]
}

/** İzin: manufacturing.bom.read */
export const ListBoms = defineQuery<Record<string, never>, BomDto[]>('manufacturing.list-boms.v1')
/** İzin: manufacturing.bom.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageBoms = defineQuery<{ readonly grid: PageRequest }, PageResult<BomDto>>('manufacturing.page-boms.v1')
/** İzin: manufacturing.bom.read */
export const GetBom = defineQuery<{ readonly id: string }, BomDetailDto>('manufacturing.get-bom.v1')
/** İzin: manufacturing.bom.create */
export const CreateBom = defineCommand<BomDocumentInput, BomDetailDto>('manufacturing.create-bom.v1')
/** İzin: manufacturing.bom.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateBom = defineCommand<
  BomDocumentInput & { readonly id: string; readonly version: number },
  BomDetailDto
>('manufacturing.update-bom.v1')
/** İzin: manufacturing.bom.delete */
export const DeleteBom = defineCommand<{ readonly id: string }, void>('manufacturing.delete-bom.v1')

export type BomStatus = 'draft' | 'active' | 'archived'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const BomMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'active', label: 'Kullanımda', tone: 'success' },
    { id: 'archived', label: 'Arşiv', aside: true },
  ],
  transitions: [
    { id: 'activate', label: 'Kullanıma al', from: ['draft', 'archived'], to: 'active', group: 'Süreç', requireLines: true },
    { id: 'revise', label: 'Düzenlemeye aç', from: ['active'], to: 'draft', group: 'Süreç', requireLines: false },
    { id: 'archive', label: 'Arşivle', from: ['draft', 'active'], to: 'archived', group: 'Süreç', requireLines: false },
  ],
} as const satisfies {
  initial: BomStatus
  states: ReadonlyArray<{ id: BomStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly BomStatus[]; to: BomStatus; group: string; requireLines: boolean }>
})

/** İzin: manufacturing.bom.activate. Kullanıma al: draft | archived → active */
export const ActivateBom = defineCommand<{ readonly id: string; readonly version: number }, BomDetailDto>(
  'manufacturing.activate-bom.v1'
)

/** İzin: manufacturing.bom.revise. Düzenlemeye aç: active → draft */
export const ReviseBom = defineCommand<{ readonly id: string; readonly version: number }, BomDetailDto>(
  'manufacturing.revise-bom.v1'
)

/** İzin: manufacturing.bom.archive. Arşivle: draft | active → archived */
export const ArchiveBom = defineCommand<{ readonly id: string; readonly version: number }, BomDetailDto>(
  'manufacturing.archive-bom.v1'
)
/** İzin: manufacturing.bom.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListBomLinkChoices = defineQuery<
  { readonly source: 'productVariant' },
  Array<{ readonly value: string; readonly label: string }>
>('manufacturing.list-bom-link-choices.v1')
export interface BomTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: manufacturing.bom.read. Kaydın geçmişi, en yeni önce. */
export const GetBomTimeline = defineQuery<{ readonly id: string }, BomTimelineItem[]>('manufacturing.get-bom-timeline.v1')
/** İzin: manufacturing.bom.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetBomCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'manufacturing.get-bom-custom-fields.v1'
)
