/** Adaylar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import {
  defineCommand,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
  type StateTone,
} from '@atlas/sdk'

/** Sektör seçenekleri */
export const LeadIndustryOptions = translated([
  { value: 'manufacturing', label: 'Üretim' },
  { value: 'trade', label: 'Ticaret ve perakende' },
  { value: 'food', label: 'Gıda' },
  { value: 'construction', label: 'İnşaat' },
  { value: 'logistics', label: 'Lojistik' },
  { value: 'technology', label: 'Teknoloji' },
  { value: 'health', label: 'Sağlık' },
  { value: 'tourism', label: 'Turizm' },
  { value: 'public', label: 'Kamu' },
  { value: 'services', label: 'Hizmet' },
  { value: 'other', label: 'Diğer' },
] as const)
export type LeadIndustry = (typeof LeadIndustryOptions)[number]['value']

/** Şirket büyüklüğü seçenekleri */
export const LeadCompanySizeOptions = translated([
  { value: 'micro', label: '1-9 çalışan' },
  { value: 'small', label: '10-49 çalışan' },
  { value: 'medium', label: '50-249 çalışan' },
  { value: 'large', label: '250 ve üstü çalışan' },
] as const)
export type LeadCompanySize = (typeof LeadCompanySizeOptions)[number]['value']

export interface LeadDto {
  readonly id: string
  readonly number: string
  readonly title: string
  readonly companyName: string
  readonly contactName: string
  readonly email: string
  readonly phone: string
  readonly industry: LeadIndustry | null
  readonly companySize: LeadCompanySize | null
  readonly message: string
  readonly taxNumber: string
  readonly taxOfficeId: string | null
  readonly sourceId: string | null
  readonly campaignId: string | null
  readonly ownerId: string | null
  readonly score: number | null
  readonly consentMarketing: boolean
  readonly disqualifyReason: string
  readonly partnerId: string | null
  readonly opportunityId: string | null
  readonly stageId: string | null
  readonly status: LeadStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface LeadInput {
  readonly title: string
  readonly companyName: string
  readonly contactName?: string
  readonly email?: string
  readonly phone?: string
  readonly industry?: LeadIndustry
  readonly companySize?: LeadCompanySize
  readonly message?: string
  readonly taxNumber?: string
  readonly taxOfficeId?: string
  readonly sourceId?: string
  readonly campaignId?: string
  readonly ownerId?: string
  readonly score?: number
  readonly consentMarketing?: boolean
  readonly disqualifyReason?: string
  readonly partnerId?: string
  readonly opportunityId?: string
  readonly stageId?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: crm.lead.read */
export const ListLeads = defineQuery<Record<string, never>, LeadDto[]>('crm.list-leads.v1')
/** İzin: crm.lead.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageLeads = defineQuery<{ readonly grid: PageRequest }, PageResult<LeadDto>>('crm.page-leads.v1')
/** İzin: crm.lead.read */
export const GetLead = defineQuery<{ readonly id: string }, LeadDto>('crm.get-lead.v1')
/** İzin: crm.lead.create */
export const CreateLead = defineCommand<LeadInput, LeadDto>('crm.create-lead.v1')
/** İzin: crm.lead.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateLead = defineCommand<
  LeadInput & { readonly id: string; readonly version: number },
  LeadDto
>('crm.update-lead.v1')
/** İzin: crm.lead.delete */
export const DeleteLead = defineCommand<{ readonly id: string }, void>('crm.delete-lead.v1')

export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'converted' | 'disqualified'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const LeadMachine = translated({
  initial: 'new',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['new', 'contacted', 'qualified'],
  states: [
    { id: 'new', label: 'Yeni', tone: 'info' },
    { id: 'contacted', label: 'Görüşüldü', tone: 'info' },
    { id: 'qualified', label: 'Nitelikli', tone: 'info' },
    { id: 'converted', label: 'Dönüştürüldü', tone: 'success' },
    { id: 'disqualified', label: 'Elendi', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'contact', label: 'Görüşüldü', from: ['new'], to: 'contacted', group: 'Süreç' },
    { id: 'qualify', label: 'Cariye dönüştür', from: ['contacted'], to: 'qualified', group: 'Süreç' },
    { id: 'convert', label: 'Fırsat aç', from: ['qualified'], to: 'converted', group: 'Süreç' },
    { id: 'disqualify', label: 'Ele', from: ['new', 'contacted', 'qualified'], to: 'disqualified', group: 'Süreç' },
  ],
} as const satisfies {
  initial: LeadStatus
  editable: readonly LeadStatus[]
  states: ReadonlyArray<{ id: LeadStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly LeadStatus[]; to: LeadStatus; group: string }>
})

/** İzin: crm.lead.contact. Görüşüldü: new → contacted */
export const ContactLead = defineCommand<{ readonly id: string; readonly version: number }, LeadDto>(
  'crm.contact-lead.v1'
)

/** İzin: crm.lead.qualify. Cariye dönüştür: contacted → qualified */
export const QualifyLead = defineCommand<{ readonly id: string; readonly version: number }, LeadDto>(
  'crm.qualify-lead.v1'
)

/** İzin: crm.lead.convert. Fırsat aç: qualified → converted */
export const ConvertLead = defineCommand<{ readonly id: string; readonly version: number }, LeadDto>(
  'crm.convert-lead.v1'
)

/** İzin: crm.lead.disqualify. Ele: new | contacted | qualified → disqualified */
export const DisqualifyLead = defineCommand<{ readonly id: string; readonly version: number }, LeadDto>(
  'crm.disqualify-lead.v1'
)
/** İzin: crm.lead.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListLeadLinkChoices = defineQuery<
  { readonly source: 'baseTaxOffice' | 'baseUser' | 'contactsPartner' },
  Array<{ readonly value: string; readonly label: string }>
>('crm.list-lead-link-choices.v1')
export interface LeadTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: crm.lead.read. Kaydın geçmişi, en yeni önce. */
export const GetLeadTimeline = defineQuery<{ readonly id: string }, LeadTimelineItem[]>('crm.get-lead-timeline.v1')
/** İzin: crm.lead.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetLeadCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'crm.get-lead-custom-fields.v1'
)
