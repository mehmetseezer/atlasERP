/** Aktiviteler sözleşmeleri (üreten: atlas make:entity). */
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

/** Tür seçenekleri */
export const ActivityKindOptions = translated([
  { value: 'call', label: 'Arama' },
  { value: 'meeting', label: 'Toplantı' },
  { value: 'email', label: 'E-posta' },
  { value: 'task', label: 'Görev' },
] as const)
export type ActivityKind = (typeof ActivityKindOptions)[number]['value']

/** Görüşmenin sonucu: ulaşılamayan arama görüşme sayılmaz */
export const ActivityResultOptions = translated([
  { value: 'reached', label: 'Görüşüldü' },
  { value: 'no_answer', label: 'Ulaşılamadı' },
] as const)
export type ActivityResult = (typeof ActivityResultOptions)[number]['value']

export interface ActivityDto {
  readonly id: string
  readonly kind: ActivityKind
  readonly subject: string
  readonly dueOn: string
  /** SS:DD; gün içinde herhangi bir saatse boş */
  readonly dueTime: string
  readonly ownerId: string | null
  readonly opportunityId: string | null
  readonly leadId: string | null
  readonly durationMin: number | null
  readonly outcome: string
  /** Görüşme kaydından gelir; yalnızca "Yapıldı" işaretlenen aktivitede boş */
  readonly result: ActivityResult | ''
  readonly status: ActivityStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ActivityInput {
  readonly kind: ActivityKind
  readonly subject: string
  readonly dueOn: string
  readonly dueTime?: string
  readonly ownerId?: string
  readonly opportunityId?: string
  readonly leadId?: string
  readonly durationMin?: number
  readonly outcome?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: crm.activity.read */
export const ListActivities = defineQuery<Record<string, never>, ActivityDto[]>('crm.list-activities.v1')
/** İzin: crm.activity.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageActivities = defineQuery<{ readonly grid: PageRequest }, PageResult<ActivityDto>>('crm.page-activities.v1')
/** İzin: crm.activity.read */
export const GetActivity = defineQuery<{ readonly id: string }, ActivityDto>('crm.get-activity.v1')
/** İzin: crm.activity.create */
export const CreateActivity = defineCommand<ActivityInput, ActivityDto>('crm.create-activity.v1')
/** İzin: crm.activity.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateActivity = defineCommand<
  ActivityInput & { readonly id: string; readonly version: number },
  ActivityDto
>('crm.update-activity.v1')
/** İzin: crm.activity.delete */
export const DeleteActivity = defineCommand<{ readonly id: string }, void>('crm.delete-activity.v1')

export type ActivityStatus = 'planned' | 'done'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ActivityMachine = translated({
  initial: 'planned',
  states: [
    { id: 'planned', label: 'Planlandı', tone: 'info' },
    { id: 'done', label: 'Yapıldı', tone: 'success' },
  ],
  transitions: [
    { id: 'complete', label: 'Yapıldı', from: ['planned'], to: 'done', group: 'Süreç' },
  ],
} as const satisfies {
  initial: ActivityStatus
  states: ReadonlyArray<{ id: ActivityStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ActivityStatus[]; to: ActivityStatus; group: string }>
})

/** İzin: crm.activity.complete. Yapıldı: planned → done */
export const CompleteActivity = defineCommand<{ readonly id: string; readonly version: number }, ActivityDto>(
  'crm.complete-activity.v1'
)
/** İzin: crm.activity.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListActivityLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('crm.list-activity-link-choices.v1')
/** İzin: crm.activity.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetActivityCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'crm.get-activity-custom-fields.v1'
)
