/** Haftalık zaman çizelgesi, toplu onay ve zaman faturalama sözleşmeleri. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { TimesheetDto } from './timesheet.ts'

export interface WeekCellDto {
  /** Düzenlenebilir (taslak) süre; kayıt yoksa '' */
  readonly draft: string
  /** Onaya gitmiş, onaylanmış ya da faturalanmış süre; yoksa '' */
  readonly locked: string
  /** Bu günde birden çok taslak var; hücre yerine kayıtlardan düzenlenir */
  readonly several: boolean
}
export interface WeekRowDto {
  readonly projectId: string
  readonly taskId: string | null
  readonly label: string
  /** Pazartesiden pazara */
  readonly cells: readonly WeekCellDto[]
  readonly total: string
}
export interface TimesheetWeekDto {
  /** Haftanın pazartesisi */
  readonly from: string
  readonly days: readonly string[]
  readonly rows: readonly WeekRowDto[]
  readonly dayTotals: readonly string[]
  readonly total: string
  readonly drafts: number
  readonly rejected: ReadonlyArray<{ readonly id: string; readonly workDate: string; readonly reason: string }>
  /** Zaman yazılabilen proje ve görevler; değer "proje" ya da "proje|görev" */
  readonly choices: ReadonlyArray<{ readonly value: string; readonly label: string }>
}

/** İzin: project.timesheet.read. Oturumdaki kullanıcının haftası; tarih haftanın herhangi bir günüdür, boşsa bugün. */
export const GetTimesheetWeek = defineQuery<{ readonly date?: string }, TimesheetWeekDto>('project.get-timesheet-week.v1')

export interface TimesheetWeekInput {
  /** Haftanın pazartesisi */
  readonly from: string
  /** `hours`: pazartesiden pazara yedi değer; boş ya da "0" taslağı siler */
  readonly rows: ReadonlyArray<{ readonly projectId: string; readonly taskId?: string; readonly hours: readonly string[] }>
  /** Kaydettikten sonra haftanın bütün taslaklarını onaya gönderir (izin: project.timesheet.submit) */
  readonly submit?: boolean
}
/** İzin: project.timesheet.create. Yalnızca oturumdaki kullanıcının kayıtlarını yazar. */
export const SaveTimesheetWeek = defineCommand<TimesheetWeekInput, { readonly saved: number; readonly submitted: number }>('project.save-timesheet-week.v1')

/** İzin: project.timesheet.approve. Seçilen kayıtların hepsi onaylanır ya da hiçbiri. */
export const ApproveTimesheets = defineCommand<{ readonly ids: readonly string[] }, { readonly count: number }>('project.approve-timesheets.v1')
/** İzin: project.timesheet.reject */
export const RejectTimesheets = defineCommand<{ readonly ids: readonly string[]; readonly rejectReason: string }, { readonly count: number }>('project.reject-timesheets.v1')
/** İzin: project.timesheet.approve. Oturumdaki kullanıcının onaylayabileceği kayıtlar. */
export const ListPendingTimesheets = defineQuery<Record<string, never>, TimesheetDto[]>('project.list-pending-timesheets.v1')

export interface BillableTimeDto extends TimesheetDto {
  /** Üyenin, yoksa projenin saat ücreti; ikisi de yoksa null ve kayıt faturalanamaz */
  readonly rate: string | null
  readonly amount: string | null
  readonly currencyCode: string
}
/** İzin: project.timesheet.invoice. Onaylı, faturalanabilir ve faturalanmamış zaman (kural 3). */
export const ListBillableTime = defineQuery<{ readonly projectId?: string }, BillableTimeDto[]>('project.list-billable-time.v1')
export interface BillableExpenseDto {
  readonly id: string
  readonly projectId: string
  readonly spentOn: string
  readonly description: string
  readonly documentNo: string
  /** Kâr yüzdesi eklenmiş, vergi hariç */
  readonly amount: string
  readonly currencyCode: string
}
/** İzin: project.timesheet.invoice. Onaylı, müşteriye yansıtılacak ve faturalanmamış masraflar. */
export const ListBillableExpenses = defineQuery<{ readonly projectId?: string }, BillableExpenseDto[]>('project.list-billable-expenses.v1')
/** İzin: project.timesheet.invoice ve finance.invoice.create. Zaman ve masraflardan tek satış faturası taslağı açar; kayıtlar faturalandı olur. */
export const InvoiceTimesheets = defineCommand<
  { readonly projectId: string; readonly ids?: readonly string[]; readonly expenseIds?: readonly string[]; readonly invoiceDate?: string },
  { readonly invoiceId: string; readonly count: number }
>('project.invoice-timesheets.v1')
/** İzin: project.timesheet.invoice. finance kurulu ve etkin mi. */
export const CanInvoiceTime = defineQuery<Record<string, never>, boolean>('project.can-invoice-time.v1')
