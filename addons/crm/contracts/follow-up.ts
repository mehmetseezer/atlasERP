/** Günlük iş (ADR-0084): takip listesi, görüşme kaydı, adaydan fırsata geçiş, nedeniyle kapatma ve aday aktarma. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { ActivityDto, ActivityKind, ActivityResult } from './activity.ts'
import type { LeadDto } from './lead.ts'
import type { OpportunityDetailDto } from './opportunity.ts'
import type { OpportunityLineInput } from './opportunity-line.ts'

/** Listeye düşme nedeni, önem sırasıyla: geciken ve bugünkü iş, aranmamış yeni aday (gecikmiş, yeni), geçmiş kapanış, teklif takibi, sessizlik, plansızlık */
export type FollowUpReasonDto = 'overdue' | 'today' | 'lateLead' | 'newLead' | 'closePassed' | 'quoteDue' | 'silent' | 'noNextStep'

export interface FollowUpDto {
  /** Bağlı kaydı olmayan aktivite `task` olur */
  readonly type: 'lead' | 'opportunity' | 'task'
  readonly id: string
  readonly number: string
  readonly title: string
  readonly reason: FollowUpReasonDto
  /** Nedenin üzerinden geçen gün */
  readonly days: number
  /** Cari ya da adayın şirketi */
  readonly company: string
  readonly contact: string
  readonly phone: string
  readonly email: string
  readonly ownerId: string | null
  readonly hot: boolean
  /** Beklenen gelir; adayda null */
  readonly revenue: string | null
  /** Günü gelen aktivite */
  readonly activity: { readonly id: string; readonly kind: ActivityKind; readonly subject: string; readonly dueOn: string; readonly dueTime: string } | null
  /** Son görüşmede yazılan */
  readonly lastNote: string
  readonly lastOn: string | null
  /** Takip günü gelen teklif */
  readonly quotationId: string | null
}
export type FollowUpScope = 'mine' | 'all'
/** İzin: crm.workspace.read. Her kayıt türü kendi görme izni ve kayıt kuralıyla süzülür. `mine`: kendisinin ve sahipsiz kayıtlar. */
export const GetFollowUps = defineQuery<{ readonly scope: FollowUpScope; readonly ownerId?: string }, FollowUpDto[]>('crm.get-follow-ups.v1')

/** Bir adayın ya da fırsatın görüşme geçmişi ve sıradaki işi */
export interface RelationshipDto {
  /** Aranacak kişi: fırsatta geldiği adayın kişisi, yoksa carinin bilgisi */
  readonly contact: { readonly company: string; readonly name: string; readonly phone: string; readonly email: string }
  /** Yapılmamış aktiviteler, günü en yakın olan önce */
  readonly planned: readonly ActivityDto[]
  readonly history: readonly ActivityDto[]
  /** Açık kayıt ilgi istiyorsa nedeni */
  readonly attention: { readonly reason: FollowUpReasonDto; readonly days: number } | null
  /** Fırsatın geldiği aday */
  readonly lead: { readonly id: string; readonly number: string; readonly title: string; readonly message: string; readonly source: string } | null
}
/** İzin: crm.activity.read. Aday ya da fırsattan biri verilir. */
export const GetRelationship = defineQuery<{ readonly leadId?: string; readonly opportunityId?: string }, RelationshipDto>('crm.get-relationship.v1')

export interface ContactLogInput {
  /** Planlanmış aktivitenin sonucu; yoksa aday ya da fırsat verilir ve yapılmış aktivite açılır */
  readonly activityId?: string
  readonly leadId?: string
  readonly opportunityId?: string
  readonly kind: ActivityKind
  readonly result: ActivityResult
  /** Ulaşıldıysa zorunlu; görevde boş kalabilir */
  readonly outcome?: string
  readonly durationMin?: number
  readonly next?: { readonly kind: ActivityKind; readonly subject?: string; readonly dueOn: string; readonly dueTime?: string }
}
/**
 * İzin: crm.activity.complete. Sonucu yazar, sonraki adımı planlar. Görüşülen yeni aday "Görüşüldü" olur; sahipsiz kaydın sahibi
 * görüşmeyi yapan olur.
 */
export const LogContact = defineCommand<ContactLogInput, { readonly activity: ActivityDto; readonly next: ActivityDto | null }>('crm.log-contact.v1')

export interface LeadToOpportunityInput {
  readonly id: string
  readonly version: number
  /** Var olan cari; boşsa adayın bilgisiyle potansiyel müşteri açılır */
  readonly partnerId?: string
  readonly companyName?: string
  readonly taxNumber?: string
  readonly taxOfficeId?: string
  readonly name: string
  readonly stageId: string
  readonly expectedRevenue?: string
  readonly expectedClose?: string
  readonly lines: readonly OpportunityLineInput[]
  /** Fırsattan hemen teklif taslağı açılır; satır ister */
  readonly quote?: boolean
}
/** İzin: crm.lead.convert. Cari, ilgili kişi, fırsat ve istenirse teklif tek transaction'da açılır. */
export const ConvertLeadToOpportunity = defineCommand<LeadToOpportunityInput, OpportunityDetailDto>('crm.convert-lead-to-opportunity.v1')

/** İzin: crm.opportunity.lose. Kayıp nedeniyle birlikte kapatır. */
export const CloseLostOpportunity = defineCommand<{ readonly id: string; readonly version: number; readonly lostReasonId: string; readonly lostNote?: string }, OpportunityDetailDto>(
  'crm.close-lost-opportunity.v1'
)
/** İzin: crm.opportunity.read. Fırsattan açılmış, sonuçlanmamış teklifler. */
export const ListOpenQuotes = defineQuery<{ readonly opportunityId: string }, ReadonlyArray<{ readonly id: string; readonly number: string }>>('crm.list-open-quotes.v1')
/** İzin: crm.lead.disqualify. Eleme nedeniyle birlikte kapatır. */
export const RejectLead = defineCommand<{ readonly id: string; readonly version: number; readonly reason: string }, LeadDto>('crm.reject-lead.v1')

// --- Aday aktarma ---------------------------------------------------------------------------

/** Aktarılan adaya sahip verme */
export const LeadImportOwnerOptions = translated([
  { value: 'me', label: 'Bana ver' },
  { value: 'none', label: 'Sahipsiz kalsın' },
  { value: 'team', label: 'Ekibe sırayla dağıt' },
] as const)
export type LeadImportOwner = (typeof LeadImportOwnerOptions)[number]['value']
export interface LeadImportInput {
  /** Başlık satırıyla birlikte tablo (sekme, virgül ya da noktalı virgül ayraçlı) */
  readonly content: string
  /** Tabloda yazmayan konu, kaynak ve kampanya */
  readonly title?: string
  readonly sourceId?: string
  readonly campaignId?: string
  readonly owner: LeadImportOwner
  readonly teamId?: string
  /** Kayıtlı aday ya da cariyle eşleşen satırlar da aktarılsın */
  readonly includeDuplicates?: boolean
}
export interface LeadImportRowDto {
  readonly line: number
  readonly companyName: string
  readonly contactName: string
  readonly phone: string
  readonly email: string
  readonly title: string
  readonly source: string
  /** Sorunlu satır aktarmayı durdurur */
  readonly problem: string
  /** Kayıtlı aday ya da cariyle eşleşme; seçenek kapalıyken satır atlanır */
  readonly duplicate: string
}
export interface LeadImportPreviewDto {
  /** Tablo okunamadıysa nedeni */
  readonly problem: string
  readonly problemCount: number
  readonly duplicateCount: number
  /** Aktarılacak satır sayısı */
  readonly importCount: number
  readonly rows: readonly LeadImportRowDto[]
}
/** İzin: crm.lead.import */
export const PreviewLeadImport = defineQuery<LeadImportInput, LeadImportPreviewDto>('crm.preview-lead-import.v1')
/** İzin: crm.lead.import. Sorunlu satır varken hiçbir aday açılmaz. */
export const ImportLeads = defineCommand<LeadImportInput, { readonly imported: number; readonly skipped: number }>('crm.import-leads.v1')
/** İzin: crm.lead.import. Dağıtım yapılabilecek satış ekipleri. */
export const ListLeadImportTeams = defineQuery<Record<string, never>, Array<{ readonly value: string; readonly label: string }>>('crm.list-lead-import-teams.v1')
