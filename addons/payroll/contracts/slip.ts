/** Bordro satırları, dönem denetimi, raporlar ve ödeme listesi sözleşmeleri. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { ContractSgkStatus } from './contract.ts'

/** Personelin aylık bordrosu; personel ve ücret bilgisi hesaplandığı andaki hâlidir. */
export interface SlipDto {
  readonly id: string
  readonly periodId: string
  readonly month: string
  readonly employeeId: string
  readonly employeeNo: string
  readonly employeeName: string
  readonly department: string
  readonly costCenter: string
  readonly sgkWorkplace: string
  readonly sgkNo: string
  readonly sgkStatus: ContractSgkStatus
  readonly startedOn: string | null
  readonly endedOn: string | null
  readonly days: number
  readonly missingDays: number
  readonly missingDayCode: string | null
  readonly gross: string
  readonly sgkBase: string
  readonly sgkEmployee: string
  readonly unemploymentEmployee: string
  readonly insuranceRelief: string
  readonly taxBase: string
  /** Yılın önceki aylarından gelen matrah */
  readonly taxPrior: string
  readonly tax: string
  readonly taxExemption: string
  readonly stamp: string
  readonly stampExemption: string
  /** Yasal kesintilerden sonraki net */
  readonly net: string
  readonly deductions: string
  /** Ödenecek tutar */
  readonly payable: string
  readonly sgkEmployer: string
  readonly unemploymentEmployer: string
  readonly incentiveCode: string
  readonly incentiveLaw: string
  readonly incentiveDocument: string
  readonly incentiveAmount: string
  readonly employerCost: string
}
export interface SlipLineDto {
  readonly kind: 'earning' | 'deduction'
  readonly code: string
  readonly name: string
  readonly quantity: string | null
  readonly amount: string
}
export interface SlipDetailDto extends SlipDto {
  readonly lines: readonly SlipLineDto[]
  readonly periodNumber: string
  /** Dönem kesinleşmediyse pusula taslaktır */
  readonly isPosted: boolean
}
/** İzin: payroll.period.read */
export const ListSlips = defineQuery<{ readonly periodId: string }, SlipDto[]>('payroll.list-slips.v1')
/** İzin: payroll.period.read */
export const GetSlip = defineQuery<{ readonly id: string }, SlipDetailDto>('payroll.get-slip.v1')

/** Çıktının anteti */
export interface PayrollLetterheadDto {
  readonly name: string
  readonly address: string
  /** Logo yoksa boş */
  readonly logoUrl: string
  readonly facts: ReadonlyArray<{ readonly label: string; readonly value: string }>
}
/** İzin: payroll.period.read */
export const GetPayrollLetterhead = defineQuery<Record<string, never>, PayrollLetterheadDto>('payroll.get-letterhead.v1')

export interface EmployeeCostDto {
  readonly employeeId: string
  readonly period: string
  readonly days: number
  readonly gross: string
  readonly employerCost: string
}
/** İzin: payroll.period.read. Kesinleşmiş dönemin (YYYY-AA) işveren maliyeti; yoksa null. */
export const GetEmployeeCost = defineQuery<{ readonly employeeId: string; readonly period: string }, EmployeeCostDto | null>('payroll.get-employee-cost.v1')

/** Dönemin hesaplanmasını engelleyenler ve uyarılar */
export interface PeriodCheckDto {
  readonly people: number
  readonly timesheets: number
  readonly blockers: readonly string[]
  readonly warnings: readonly string[]
}
/** İzin: payroll.period.read; ayrıca hr'de bütün personeli ve izinleri görme izni */
export const CheckPeriod = defineQuery<{ readonly periodId: string }, PeriodCheckDto>('payroll.check-period.v1')
export interface FillResultDto {
  readonly filled: number
  /** Elle düzeltildiği için dokunulmayan */
  readonly kept: number
}
/** İzin: payroll.timesheet.update. Açık dönemin puantajını hr kayıtlarından yeniden doldurur; elle düzeltilenler kalır. */
export const FillTimesheets = defineCommand<{ readonly periodId: string }, FillResultDto>('payroll.fill-timesheets.v1')

export interface PackResultDto {
  readonly added: number
  readonly skipped: number
}
/** İzin: payroll.parameter.create. Hazır paketteki eksik parametre ve teşvikleri ekler; var olanı değiştirmez. */
export const LoadParameterPack = defineCommand<Record<string, never>, PackResultDto>('payroll.load-parameter-pack.v1')

export const PayrollReportOptions = translated([
  { value: 'icmal', label: 'Bordro icmali' },
  { value: 'maliyet', label: 'Masraf merkezi bazında personel gideri' },
  { value: 'aphb', label: 'APHB hazırlık (SGK prim listesi)' },
  { value: 'muhsgk', label: 'MUHSGK hazırlık (vergi listesi)' },
  { value: 'tesvik', label: 'Teşvik raporu' },
  { value: 'odeme', label: 'Ödeme listesi' },
  { value: 'yillik', label: 'Yıllık ücret özeti' },
  { value: 'kidem', label: 'Kıdem ve ihbar yükü' },
  { value: 'fark', label: 'Fark bordrosu ek prim listesi' },
] as const)
export type PayrollReportKind = (typeof PayrollReportOptions)[number]['value']
export interface PayrollReportColumn {
  readonly label: string
  readonly isAmount: boolean
}
export interface PayrollReportDto {
  readonly kind: PayrollReportKind
  readonly title: string
  readonly subtitle: string
  readonly columns: readonly PayrollReportColumn[]
  readonly rows: ReadonlyArray<readonly string[]>
  /** Tutar sütunlarının toplamı; diğerleri boş */
  readonly totals: readonly string[]
  readonly notes: readonly string[]
}
/** İzin: payroll.report.read. `yillik` dönemin yılını, `kidem` dönemin son gününü kullanır. */
export const GetPayrollReport = defineQuery<{ readonly kind: PayrollReportKind; readonly periodId: string }, PayrollReportDto>('payroll.get-report.v1')

/**
 * İzin: payroll.payment.export ve hr.employee.sensitive. IBAN görüntülemelerini denetim kaydına yazar; dosya
 * ardından bir dakika içinde GetBankFile ile okunur. IBAN komutun sonucunda dönmez.
 */
export const PrepareBankFile = defineCommand<{ readonly periodId: string }, void>('payroll.prepare-bank-file.v1')
export interface BankFileRowDto {
  readonly employeeNo: string
  readonly employeeName: string
  readonly iban: string
  readonly amount: string
  readonly description: string
}
/** İzin: payroll.payment.export ve önceden PrepareBankFile */
export const GetBankFile = defineQuery<{ readonly periodId: string }, BankFileRowDto[]>('payroll.get-bank-file.v1')

/** Çalışma alanı */
export interface PayrollOverviewDto {
  readonly period: { readonly id: string; readonly number: string; readonly month: string; readonly status: string } | null
  readonly check: PeriodCheckDto | null
  readonly pendingApprovals: number
  readonly hired: ReadonlyArray<{ readonly name: string; readonly date: string }>
  readonly left: ReadonlyArray<{ readonly name: string; readonly date: string }>
  /** Gelecek ay geçerli değeri olmayan parametreler */
  readonly expiring: readonly string[]
}
/** İzin: payroll.workspace.read */
export const GetPayrollOverview = defineQuery<Record<string, never>, PayrollOverviewDto>('payroll.get-overview.v1')
