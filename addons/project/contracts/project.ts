/** Projeler sözleşmeleri (üreten: atlas make:entity). */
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

/** Sözleşme türü seçenekleri */
export const ProjectBillingTypeOptions = translated([
  { value: 'time_material', label: 'Zaman ve malzeme' },
  { value: 'fixed', label: 'Sabit fiyat' },
  { value: 'progress', label: 'Hakediş' },
  { value: 'internal', label: 'İç proje' },
] as const)
export type ProjectBillingType = (typeof ProjectBillingTypeOptions)[number]['value']

/** Kimler görür seçenekleri */
export const ProjectPrivacyOptions = translated([
  { value: 'team', label: 'Yalnızca ekip' },
  { value: 'company', label: 'Bütün şirket' },
] as const)
export type ProjectPrivacy = (typeof ProjectPrivacyOptions)[number]['value']

/** Para birimi seçenekleri */
export const ProjectCurrencyCodeOptions = [
  { value: 'TRY', label: 'TRY' },
  { value: 'USD', label: 'USD' },
  { value: 'EUR', label: 'EUR' },
  { value: 'GBP', label: 'GBP' },
] as const
export type ProjectCurrencyCode = (typeof ProjectCurrencyCodeOptions)[number]['value']

export interface ProjectDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly partnerId: string | null
  readonly billingType: ProjectBillingType
  readonly managerUserId: string
  readonly privacy: ProjectPrivacy
  readonly startDate: string | null
  readonly endDate: string | null
  readonly budgetHours: string | null
  readonly budgetAmount: string | null
  readonly contractAmount: string | null
  readonly currencyCode: ProjectCurrencyCode
  readonly hourlyRate: string | null
  readonly taxId: string | null
  readonly description: string
  readonly salesOrderRef: string
  readonly status: ProjectStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ProjectInput {
  readonly code: string
  readonly name: string
  readonly partnerId?: string
  readonly billingType: ProjectBillingType
  readonly managerUserId: string
  readonly privacy: ProjectPrivacy
  readonly startDate?: string
  readonly endDate?: string
  readonly budgetHours?: string
  readonly budgetAmount?: string
  readonly contractAmount?: string
  readonly currencyCode: ProjectCurrencyCode
  readonly hourlyRate?: string
  readonly taxId?: string
  readonly description?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: project.project.read */
export const ListProjects = defineQuery<Record<string, never>, ProjectDto[]>('project.list-projects.v1')
/** İzin: project.project.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageProjects = defineQuery<{ readonly grid: PageRequest }, PageResult<ProjectDto>>('project.page-projects.v1')
/** İzin: project.project.read */
export const GetProject = defineQuery<{ readonly id: string }, ProjectDto>('project.get-project.v1')
/** İzin: project.project.create */
export const CreateProject = defineCommand<ProjectInput, ProjectDto>('project.create-project.v1')
/** İzin: project.project.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateProject = defineCommand<
  ProjectInput & { readonly id: string; readonly version: number },
  ProjectDto
>('project.update-project.v1')
/** İzin: project.project.delete */
export const DeleteProject = defineCommand<{ readonly id: string }, void>('project.delete-project.v1')

export type ProjectStatus = 'draft' | 'active' | 'on_hold' | 'done' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ProjectMachine = translated({
  initial: 'draft',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['draft', 'active', 'on_hold'],
  states: [
    { id: 'draft', label: 'Hazırlık' },
    { id: 'active', label: 'Sürüyor', tone: 'info' },
    { id: 'on_hold', label: 'Beklemede', tone: 'warning', aside: true },
    { id: 'done', label: 'Tamamlandı', tone: 'success' },
    { id: 'cancelled', label: 'İptal', aside: true },
  ],
  transitions: [
    { id: 'start', label: 'Başlat', from: ['draft', 'on_hold'], to: 'active', group: 'Süreç' },
    { id: 'hold', label: 'Beklet', from: ['active'], to: 'on_hold', group: 'Süreç' },
    { id: 'close', label: 'Projeyi kapat', from: ['active', 'on_hold'], to: 'done', group: 'Süreç' },
    { id: 'cancel', label: 'İptal et', from: ['draft', 'active', 'on_hold'], to: 'cancelled', group: 'Süreç' },
  ],
} as const satisfies {
  initial: ProjectStatus
  editable: readonly ProjectStatus[]
  states: ReadonlyArray<{ id: ProjectStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ProjectStatus[]; to: ProjectStatus; group: string }>
})

/** İzin: project.project.start. Başlat: draft | on_hold → active */
export const StartProject = defineCommand<{ readonly id: string; readonly version: number }, ProjectDto>(
  'project.start-project.v1'
)

/** İzin: project.project.hold. Beklet: active → on_hold */
export const HoldProject = defineCommand<{ readonly id: string; readonly version: number }, ProjectDto>(
  'project.hold-project.v1'
)

/** İzin: project.project.close. Projeyi kapat: active | on_hold → done */
export const CloseProject = defineCommand<{ readonly id: string; readonly version: number }, ProjectDto>(
  'project.close-project.v1'
)

/** İzin: project.project.cancel. İptal et: draft | active | on_hold → cancelled */
export const CancelProject = defineCommand<{ readonly id: string; readonly version: number }, ProjectDto>(
  'project.cancel-project.v1'
)
/** İzin: project.project.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListProjectLinkChoices = defineQuery<
  { readonly source: 'contactsPartner' | 'baseUser' | 'baseTax' },
  Array<{ readonly value: string; readonly label: string }>
>('project.list-project-link-choices.v1')
/** Proje ekranında başka modüllerin paneli. */
export const ProjectPanel = definePanelSlot<{ readonly projectId: string; readonly status: string }>(
  'project.project-panel'
)
export interface ProjectTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: project.project.read. Kaydın geçmişi, en yeni önce. */
export const GetProjectTimeline = defineQuery<{ readonly id: string }, ProjectTimelineItem[]>('project.get-project-timeline.v1')
/** İzin: project.project.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetProjectCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'project.get-project-custom-fields.v1'
)
/** İzin: project.project.read. Carinin projeleri; kullanıcının göremediği proje dönmez. */
export const ListProjectsByPartner = defineQuery<{ readonly partnerId: string }, ProjectDto[]>('project.list-projects-by-partner.v1')
