/** Ayın bordro işi (ADR-0085): iş listesi, ay girişleri, sürekli ödemeler, toplu ücret, karşılaştırma, pusula dağıtımı. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineProviderPoint, defineQuery } from '@atlas/sdk'
import type { ContractSgkStatus, ContractWagePeriod, ContractWageType } from './contract.ts'
import type { PayrollLetterheadDto, SlipDetailDto } from './slip.ts'

// --- Ayın adımları ------------------------------------------------------------------------------

export interface PeriodStepDto {
  readonly key: string
  /** `late`: son günü geçti; `info`: takip edilmez, yalnızca hatırlatılır */
  readonly state: 'done' | 'todo' | 'late' | 'info'
  readonly title: string
  readonly detail: string
  readonly href: string
  readonly action: string
}
/** Kesinleşmiş ayın başka modüllerdeki adımları (ör. muhasebe: muhtasar ve prim hizmet beyannamesi). */
export const PeriodSteps = defineProviderPoint<{ readonly periodId: string; readonly month: string }, readonly PeriodStepDto[]>('payroll.period-steps')
/** İzin: payroll.period.read. Saklanmaz; adımlar her okumada kaynağından bulunur. */
export const GetPeriodJourney = defineQuery<{ readonly periodId: string }, readonly PeriodStepDto[]>('payroll.get-period-journey.v1')

export interface PayrollTodoDto {
  readonly tone: 'danger' | 'warning' | 'info'
  readonly title: string
  readonly detail: string
  readonly href: string
  readonly action: string
}
export interface PayrollAgendaDto {
  readonly todos: readonly PayrollTodoDto[]
  /** Kesinleşmemiş ilk dönem; yoksa en son dönem */
  readonly period: { readonly id: string; readonly month: string; readonly status: string; readonly netTotal: string | null; readonly costTotal: string | null; readonly employeeCount: number | null } | null
  readonly steps: readonly PeriodStepDto[]
  /** Açık dönemin hesaplanmasını engelleyenler ve uyarılar */
  readonly blockers: readonly string[]
  readonly warnings: readonly string[]
  readonly pendingApprovals: number
  /** Bu ay işe girenler ve ayrılanlar */
  readonly hired: ReadonlyArray<{ readonly name: string; readonly date: string }>
  readonly left: ReadonlyArray<{ readonly name: string; readonly date: string }>
  /** Açılması gereken ilk ay (YYYY-AA); gerekmiyorsa boş */
  readonly nextMonth: string
}
/** İzin: payroll.workspace.read */
export const GetPayrollAgenda = defineQuery<Record<string, never>, PayrollAgendaDto>('payroll.get-agenda.v1')

export interface PayrollPersonDto {
  readonly employeeId: string
  readonly number: string
  readonly name: string
  readonly department: string
}
/** İzin: payroll.timesheet.read; ayrıca hr'de bütün personeli görme izni. Bu ay çalışan personel. */
export const ListPayrollPeople = defineQuery<Record<string, never>, readonly PayrollPersonDto[]>('payroll.list-people.v1')

// --- Sürekli ödeme ve kesintiler ----------------------------------------------------------------

export const RecurringBasisOptions = translated([
  { value: 'fixed', label: 'Her ay aynı tutar' },
  { value: 'days', label: 'Ücret gününe göre (30 gün tam tutar)' },
  { value: 'worked', label: 'Çalışılan gün başına' },
] as const)
export type RecurringBasis = (typeof RecurringBasisOptions)[number]['value']
export interface RecurringItemDto {
  readonly id: string
  readonly employeeId: string
  readonly employeeName: string
  readonly itemId: string
  readonly itemName: string
  readonly kind: 'earning' | 'deduction'
  readonly amount: string
  readonly basis: RecurringBasis
  readonly fromMonth: string
  readonly toMonth: string | null
  readonly note: string
  /** Hesaplanmış bir bordroda yer aldı; tutarı değişmez, yalnızca bitirilir */
  readonly isUsed: boolean
  readonly version: number
}
/** İzin: payroll.recurring-item.read */
export const ListRecurringItems = defineQuery<Record<string, never>, readonly RecurringItemDto[]>('payroll.list-recurring-items.v1')
/** İzin: payroll.recurring-item.manage. Seçilen herkese aynı ödeme ya da kesinti; türü o ayda zaten süren kişi atlanır. */
export const AddRecurringItems = defineCommand<
  { readonly employeeIds: readonly string[]; readonly itemId: string; readonly amount: string; readonly basis: RecurringBasis; readonly fromMonth: string; readonly toMonth?: string; readonly note?: string },
  { readonly added: number; readonly skipped: readonly string[] }
>('payroll.add-recurring-items.v1')
/** İzin: payroll.recurring-item.manage. Bordroya girmiş kaydın yalnızca bitişi ve notu değişir. */
export const UpdateRecurringItem = defineCommand<{ readonly id: string; readonly version: number; readonly amount: string; readonly toMonth?: string; readonly note?: string }, void>('payroll.update-recurring-item.v1')
/** İzin: payroll.recurring-item.manage */
export const DeleteRecurringItem = defineCommand<{ readonly id: string }, void>('payroll.delete-recurring-item.v1')

// --- Ayın girişleri -----------------------------------------------------------------------------

export interface PeriodEntryDto {
  readonly timesheetId: string
  readonly version: number
  readonly employeeId: string
  readonly number: string
  readonly name: string
  readonly department: string
  readonly sgkDays: number
  readonly workedDays: number
  readonly unpaidLeaveDays: number
  readonly sickDays: number
  readonly missingDayCode: string
  readonly overtimeHours: string
  readonly excessHours: string
  readonly holidayWorkDays: string
  readonly note: string
  readonly isManual: boolean
  /** O aya özel ve sürekli kalemler */
  readonly items: ReadonlyArray<{ readonly name: string; readonly amount: string; readonly kind: 'earning' | 'deduction'; readonly isRecurring: boolean }>
}
/** İzin: payroll.timesheet.read */
export const GetPeriodEntries = defineQuery<{ readonly periodId: string }, { readonly isOpen: boolean; readonly month: string; readonly rows: readonly PeriodEntryDto[] }>('payroll.get-period-entries.v1')
export interface PeriodEntryInput {
  readonly timesheetId: string
  readonly version: number
  readonly unpaidLeaveDays: number
  readonly sickDays: number
  readonly missingDayCode?: string
  readonly overtimeHours?: string
  readonly excessHours?: string
  readonly holidayWorkDays?: string
  readonly note?: string
}
/** İzin: payroll.timesheet.update. Yalnızca değişen satırlar yazılır; bir satır reddedilirse hiçbiri yazılmaz. */
export const SavePeriodEntries = defineCommand<{ readonly periodId: string; readonly rows: readonly PeriodEntryInput[] }, { readonly changed: number }>('payroll.save-period-entries.v1')

export interface EntryImportInput {
  readonly periodId: string
  /** Başlık satırıyla yapıştırılan tablo ya da CSV */
  readonly content: string
}
export interface EntryImportRowDto {
  readonly line: number
  readonly name: string
  /** "Prim 5.000,00 (önceki 4.000,00)" gibi yapılacaklar */
  readonly changes: readonly string[]
  readonly problem: string
}
export interface EntryImportPreviewDto {
  readonly problem: string
  readonly problemCount: number
  readonly changeCount: number
  /** Tanınmadığı için okunmayan sütunlar */
  readonly ignored: readonly string[]
  readonly rows: readonly EntryImportRowDto[]
}
/** İzin: payroll.adjustment.create */
export const PreviewEntryImport = defineQuery<EntryImportInput, EntryImportPreviewDto>('payroll.preview-entry-import.v1')
/** İzin: payroll.adjustment.create ve payroll.timesheet.update. Aynı türün önceki girişi yenisiyle değişir, boş hücreye dokunulmaz. */
export const ImportEntries = defineCommand<EntryImportInput, { readonly people: number }>('payroll.import-entries.v1')

// --- Geçen ayla karşılaştırma -------------------------------------------------------------------

export interface PeriodReviewRowDto {
  readonly slipId: string
  readonly employeeNo: string
  readonly employeeName: string
  readonly previousGross: string | null
  readonly gross: string | null
  readonly previousPayable: string | null
  readonly payable: string | null
  /** Ödenecek tutardaki fark */
  readonly difference: string
  readonly reasons: readonly string[]
  /** Nedeni bulunamayan belirgin fark ya da sıfır ödeme */
  readonly needsLook: boolean
}
export interface PeriodReviewDto {
  readonly month: string
  /** Karşılaştırılan ay; bordrosu yoksa boş */
  readonly previousMonth: string
  readonly totals: ReadonlyArray<{ readonly key: 'people' | 'gross' | 'payable' | 'cost'; readonly previous: string; readonly current: string }>
  readonly rows: readonly PeriodReviewRowDto[]
}
/** İzin: payroll.period.read */
export const GetPeriodReview = defineQuery<{ readonly periodId: string }, PeriodReviewDto>('payroll.get-period-review.v1')

// --- Toplu ücret --------------------------------------------------------------------------------

export interface WageRaiseRule {
  /** Yeni ücretin başladığı ay (YYYY-AA) */
  readonly month: string
  readonly method: 'percent' | 'amount'
  readonly value: string
  /** Yukarı yuvarlanacak kat (TL); 0 yuvarlamaz */
  readonly roundTo: number
  /** Departman adı; boşsa bütün personel */
  readonly department?: string
  /** Asgari ücretin altında kalanı asgari ücrete çıkar */
  readonly raiseToMinimum: boolean
}
export interface WageRaiseRowDto {
  readonly employeeId: string
  readonly number: string
  readonly name: string
  readonly department: string
  readonly wageType: ContractWageType
  readonly wagePeriod: ContractWagePeriod
  readonly oldAmount: string
  readonly newAmount: string
  readonly belowMinimum: boolean
  readonly problem: string
}
export interface WageRaisePreviewDto {
  readonly rows: readonly WageRaiseRowDto[]
  /** Kendiliğinden yeni asgari ücrete geçen kişi sayısı */
  readonly minimumWagers: number
  /** O ayın asgari ücreti girilmemişse boş */
  readonly minimumGross: string
}
/** İzin: payroll.contract.bulk */
export const PreviewWageRaise = defineQuery<WageRaiseRule, WageRaisePreviewDto>('payroll.preview-wage-raise.v1')
/** İzin: payroll.contract.bulk. Her kişiye ayın ilk günü başlayan yeni ücret tanımı açar; biri reddedilirse hiçbiri açılmaz. */
export const ApplyWageRaise = defineCommand<{ readonly month: string; readonly rows: ReadonlyArray<{ readonly employeeId: string; readonly amount: string }> }, { readonly raised: number }>('payroll.apply-wage-raise.v1')

export interface WageImportInput {
  readonly content: string
  /** Başlangıç sütunu boş olanların başlangıcı */
  readonly validFrom: string
}
export interface WageImportRowDto {
  readonly line: number
  readonly name: string
  readonly validFrom: string
  /** Asgari ücretlide boş */
  readonly amount: string
  readonly wageType: ContractWageType
  readonly wagePeriod: ContractWagePeriod
  readonly openingTaxBase: string
  readonly problem: string
}
export interface WageImportPreviewDto {
  readonly problem: string
  readonly problemCount: number
  readonly ignored: readonly string[]
  readonly rows: readonly WageImportRowDto[]
}
/** İzin: payroll.contract.bulk */
export const PreviewWageImport = defineQuery<WageImportInput, WageImportPreviewDto>('payroll.preview-wage-import.v1')
/** İzin: payroll.contract.bulk */
export const ImportWages = defineCommand<WageImportInput, { readonly imported: number }>('payroll.import-wages.v1')

// --- Pusula dağıtımı ----------------------------------------------------------------------------

export interface SlipDeliveryDto {
  readonly month: string
  readonly isPosted: boolean
  readonly sentAt: string | null
  readonly canEmail: boolean
  readonly version: number
  readonly rows: ReadonlyArray<{
    readonly slipId: string
    readonly employeeNo: string
    readonly employeeName: string
    /** `account`: sistemde görür; `email`: adresine gider; `print`: elden verilir */
    readonly channel: 'account' | 'email' | 'print'
    readonly email: string
    readonly emailedTo: string
    readonly viewedAt: string | null
  }>
}
/** İzin: payroll.slip.send */
export const GetSlipDelivery = defineQuery<{ readonly periodId: string }, SlipDeliveryDto>('payroll.get-slip-delivery.v1')
/** İzin: payroll.slip.send. Kesinleşmiş dönemin pusulalarını açar: hesabı olana bildirim, olmayana (istenirse) PDF ekli e-posta. */
export const SendSlips = defineCommand<{ readonly periodId: string; readonly version: number; readonly email: boolean }, { readonly notified: number; readonly emailed: number; readonly printed: number }>('payroll.send-slips.v1')

export interface MySlipDto {
  readonly id: string
  readonly month: string
  readonly gross: string
  readonly payable: string
}
/** İzin: payroll.my-slip.read. Oturumdaki kişinin dağıtılmış pusulaları, en yeni önce; kullanıcı personele bağlı değilse null. */
export const ListMySlips = defineQuery<Record<string, never>, readonly MySlipDto[] | null>('payroll.list-my-slips.v1')
/** İzin: payroll.my-slip.read */
export const GetMySlip = defineQuery<{ readonly id: string }, SlipDetailDto & { readonly company: PayrollLetterheadDto }>('payroll.get-my-slip.v1')
/** İzin: payroll.my-slip.read. Pusulanın ilk görüldüğü anı yazar. */
export const MarkMySlipViewed = defineCommand<{ readonly id: string }, void>('payroll.mark-my-slip-viewed.v1')

// --- Ücret hesaplayıcı --------------------------------------------------------------------------

export interface WageSimulationInput {
  readonly month: string
  readonly wageType: ContractWageType
  readonly amount: string
  readonly sgkStatus: ContractSgkStatus
  readonly incentiveId?: string
  readonly disabilityDegree?: '1' | '2' | '3'
  /** Yıl içinde daha önce oluşmuş vergi matrahı */
  readonly openingTaxBase?: string
}
export interface WageSimulationRowDto {
  readonly month: string
  readonly gross: string
  readonly sgk: string
  readonly incomeTax: string
  readonly stampTax: string
  readonly net: string
  readonly employerCost: string
}
/** İzin: payroll.contract.read. Kayıt açmadan, verilen aydan yıl sonuna kadar brüt, net ve işveren maliyeti. */
export const SimulateWage = defineQuery<WageSimulationInput, readonly WageSimulationRowDto[]>('payroll.simulate-wage.v1')
