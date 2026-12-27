/** Fırsatlar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import {
  defineCommand,
  definePanelSlot,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
  type StateTone,
} from '@atlas/sdk'
import type { OpportunityLineDto, OpportunityLineInput } from './opportunity-line.ts'

export interface OpportunityDto {
  readonly id: string
  readonly number: string
  readonly name: string
  readonly partnerId: string
  readonly stageId: string
  readonly expectedRevenue: string | null
  readonly expectedClose: string | null
  readonly probability: number | null
  readonly ownerId: string | null
  readonly campaignId: string | null
  readonly quotationId: string | null
  readonly lostReasonId: string | null
  readonly lostNote: string
  readonly status: OpportunityStatus
  /** Ürün toplamı */
  readonly amountTotal: string
  /** Kazanıldığı ya da kaybedildiği gün (YYYY-AA-GG) */
  readonly closedOn: string | null
  /** Ağırlıklı gelir: Beklenen gelir × Olasılık (%); biri boşsa null */
  readonly weightedRevenue: string | null
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface OpportunityInput {
  readonly name: string
  readonly partnerId: string
  readonly stageId: string
  readonly expectedRevenue?: string
  readonly expectedClose?: string
  readonly probability?: number
  readonly ownerId?: string
  readonly campaignId?: string
  readonly quotationId?: string
  readonly lostReasonId?: string
  readonly lostNote?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** Satırlarıyla birlikte kayıt */
export interface OpportunityDetailDto extends OpportunityDto {
  readonly lines: readonly OpportunityLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface OpportunityDocumentInput extends OpportunityInput {
  readonly lines: readonly OpportunityLineInput[]
}

/** İzin: crm.opportunity.read */
export const ListOpportunities = defineQuery<Record<string, never>, OpportunityDto[]>('crm.list-opportunities.v1')
/** İzin: crm.opportunity.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageOpportunities = defineQuery<{ readonly grid: PageRequest }, PageResult<OpportunityDto>>('crm.page-opportunities.v1')
/** İzin: crm.opportunity.read */
export const GetOpportunity = defineQuery<{ readonly id: string }, OpportunityDetailDto>('crm.get-opportunity.v1')
/** İzin: crm.opportunity.create */
export const CreateOpportunity = defineCommand<OpportunityDocumentInput, OpportunityDetailDto>('crm.create-opportunity.v1')
/** İzin: crm.opportunity.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateOpportunity = defineCommand<
  OpportunityDocumentInput & { readonly id: string; readonly version: number },
  OpportunityDetailDto
>('crm.update-opportunity.v1')
/** İzin: crm.opportunity.delete */
export const DeleteOpportunity = defineCommand<{ readonly id: string }, void>('crm.delete-opportunity.v1')

export type OpportunityStatus = 'open' | 'quoted' | 'won' | 'lost'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const OpportunityMachine = translated({
  initial: 'open',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['open', 'quoted'],
  states: [
    { id: 'open', label: 'Açık', tone: 'info' },
    { id: 'quoted', label: 'Teklif verildi', tone: 'info' },
    { id: 'won', label: 'Kazanıldı', tone: 'success' },
    { id: 'lost', label: 'Kaybedildi', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'quote', label: 'Teklif hazırla', from: ['open', 'quoted'], to: 'quoted', group: 'Süreç', requireLines: true },
    { id: 'win', label: 'Kazanıldı', from: ['open', 'quoted'], to: 'won', group: 'Süreç', requireLines: false },
    { id: 'lose', label: 'Kaybedildi', from: ['open', 'quoted'], to: 'lost', group: 'Süreç', requireLines: false },
    { id: 'reopen', label: 'Yeniden aç', from: ['quoted', 'won', 'lost'], to: 'open', group: 'Süreç', requireLines: false },
  ],
} as const satisfies {
  initial: OpportunityStatus
  editable: readonly OpportunityStatus[]
  states: ReadonlyArray<{ id: OpportunityStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly OpportunityStatus[]; to: OpportunityStatus; group: string; requireLines: boolean }>
})

/** İzin: crm.opportunity.quote. Teklif hazırla: open | quoted → quoted */
export const QuoteOpportunity = defineCommand<{ readonly id: string; readonly version: number }, OpportunityDetailDto>(
  'crm.quote-opportunity.v1'
)

/** İzin: crm.opportunity.win. Kazanıldı: open | quoted → won */
export const WinOpportunity = defineCommand<{ readonly id: string; readonly version: number }, OpportunityDetailDto>(
  'crm.win-opportunity.v1'
)

/** İzin: crm.opportunity.lose. Kaybedildi: open | quoted → lost */
export const LoseOpportunity = defineCommand<{ readonly id: string; readonly version: number }, OpportunityDetailDto>(
  'crm.lose-opportunity.v1'
)

/** İzin: crm.opportunity.reopen. Yeniden aç: quoted | won | lost → open */
export const ReopenOpportunity = defineCommand<{ readonly id: string; readonly version: number }, OpportunityDetailDto>(
  'crm.reopen-opportunity.v1'
)
/** İzin: crm.opportunity.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListOpportunityLinkChoices = defineQuery<
  { readonly source: 'contactsPartner' | 'baseUser' | 'salesQuotation' | 'productVariant' },
  Array<{ readonly value: string; readonly label: string }>
>('crm.list-opportunity-link-choices.v1')
/** İzin: crm.opportunity.read. Bağlı kayıtlardan okunan bilgiler; görme izni olmayan bağlantı atlanır. */
export const GetOpportunityLinked = defineQuery<{ readonly id: string }, Array<{ readonly label: string; readonly value: string }>>(
  'crm.get-opportunity-linked.v1'
)
/** Fırsat ekranında başka modüllerin paneli. */
export const OpportunityPanel = definePanelSlot<{ readonly opportunityId: string; readonly status: string }>(
  'crm.opportunity-panel'
)
/** İzin: crm.opportunity.update. Panoda sürükleme: kaydı başka bir sütuna (Aşama) taşır. */
export const MoveOpportunity = defineCommand<{ readonly id: string; readonly stageId: string }, OpportunityDetailDto>('crm.move-opportunity.v1')
export interface OpportunityTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: crm.opportunity.read. Kaydın geçmişi, en yeni önce. */
export const GetOpportunityTimeline = defineQuery<{ readonly id: string }, OpportunityTimelineItem[]>('crm.get-opportunity-timeline.v1')
/** İzin: crm.opportunity.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetOpportunityCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'crm.get-opportunity-custom-fields.v1'
)
