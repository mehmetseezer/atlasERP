/** Zaman kayıtları sözleşmeleri (üreten: atlas make:entity). */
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

/** Kaynak seçenekleri */
export const TimesheetSourceOptions = translated([
  { value: 'manual', label: 'Elle' },
  { value: 'helpdesk', label: 'Destek' },
] as const)
export type TimesheetSource = (typeof TimesheetSourceOptions)[number]['value']

export interface TimesheetDto {
  readonly id: string
  readonly projectId: string
  readonly taskId: string | null
  readonly userId: string
  readonly workDate: string
  readonly hours: string
  readonly billable: boolean
  readonly description: string
  readonly source: TimesheetSource
  readonly billRate: string | null
  readonly invoiceId: string
  readonly rejectReason: string
  readonly status: TimesheetStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TimesheetInput {
  readonly projectId: string
  readonly taskId?: string
  readonly userId: string
  readonly workDate: string
  readonly hours: string
  /** Verilmezse faturalanabilir */
  readonly billable?: boolean
  readonly description?: string
  /** Boşsa elle */
  readonly source?: TimesheetSource
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: project.timesheet.read */
export const ListTimesheets = defineQuery<Record<string, never>, TimesheetDto[]>('project.list-timesheets.v1')
/** İzin: project.timesheet.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTimesheets = defineQuery<{ readonly grid: PageRequest }, PageResult<TimesheetDto>>('project.page-timesheets.v1')
/** İzin: project.timesheet.read */
export const GetTimesheet = defineQuery<{ readonly id: string }, TimesheetDto>('project.get-timesheet.v1')
/** İzin: project.timesheet.create */
export const CreateTimesheet = defineCommand<TimesheetInput, TimesheetDto>('project.create-timesheet.v1')
/** İzin: project.timesheet.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTimesheet = defineCommand<
  TimesheetInput & { readonly id: string; readonly version: number },
  TimesheetDto
>('project.update-timesheet.v1')
/** İzin: project.timesheet.delete */
export const DeleteTimesheet = defineCommand<{ readonly id: string }, void>('project.delete-timesheet.v1')

export type TimesheetStatus = 'draft' | 'submitted' | 'approved' | 'invoiced'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const TimesheetMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'submitted', label: 'Onayda', tone: 'warning' },
    { id: 'approved', label: 'Onaylandı', tone: 'info' },
    { id: 'invoiced', label: 'Faturalandı', tone: 'success' },
  ],
  transitions: [
    { id: 'submit', label: 'Onaya gönder', from: ['draft'], to: 'submitted', group: 'Süreç' },
    { id: 'approve', label: 'Onayla', from: ['submitted'], to: 'approved', group: 'Onay' },
    { id: 'reject', label: 'Reddet', from: ['submitted'], to: 'draft', group: 'Onay' },
    { id: 'withdraw', label: 'Geri çek', from: ['submitted', 'approved'], to: 'draft', group: 'Süreç' },
    { id: 'invoice', label: 'Faturala', from: ['approved'], to: 'invoiced', group: 'Fatura' },
  ],
} as const satisfies {
  initial: TimesheetStatus
  states: ReadonlyArray<{ id: TimesheetStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly TimesheetStatus[]; to: TimesheetStatus; group: string }>
})

/** İzin: project.timesheet.submit. Onaya gönder: draft → submitted */
export const SubmitTimesheet = defineCommand<{ readonly id: string; readonly version: number }, TimesheetDto>(
  'project.submit-timesheet.v1'
)

/** İzin: project.timesheet.approve. Onayla: submitted → approved */
export const ApproveTimesheet = defineCommand<{ readonly id: string; readonly version: number }, TimesheetDto>(
  'project.approve-timesheet.v1'
)

/** İzin: project.timesheet.reject. Reddet: submitted → draft */
export const RejectTimesheet = defineCommand<{ readonly id: string; readonly version: number; readonly rejectReason: string }, TimesheetDto>(
  'project.reject-timesheet.v1'
)

/** İzin: project.timesheet.withdraw. Geri çek: submitted | approved → draft */
export const WithdrawTimesheet = defineCommand<{ readonly id: string; readonly version: number }, TimesheetDto>(
  'project.withdraw-timesheet.v1'
)

/** İzin: project.timesheet.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTimesheetLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('project.list-timesheet-link-choices.v1')
export interface TimesheetTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: project.timesheet.read. Kaydın geçmişi, en yeni önce. */
export const GetTimesheetTimeline = defineQuery<{ readonly id: string }, TimesheetTimelineItem[]>('project.get-timesheet-timeline.v1')
/** İzin: project.timesheet.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetTimesheetCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'project.get-timesheet-custom-fields.v1'
)
/** Başka modülden zaman yazma (ör. destek kaydı); kurallar ve izin CreateTimesheet ile aynıdır. */
export const LogTime = defineCommand<TimesheetInput, TimesheetDto>('project.log-time.v1')
