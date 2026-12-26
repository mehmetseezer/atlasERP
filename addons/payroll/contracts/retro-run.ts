/** Fark bordrosu sözleşmeleri (ADR-0052). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface RetroRunDto {
  readonly id: string
  readonly number: string
  /** YYYY-AA; artışın geçerli olduğu ilk ay ve son kesinleşmiş bordro ayı */
  readonly fromMonth: string
  readonly toMonth: string
  readonly reason: string
  readonly status: 'draft' | 'approved'
  /** Farkın ödeneceği dönem; onaylanınca dolar */
  readonly periodId: string | null
  readonly periodMonth: string
  readonly periodStatus: string
  readonly skipped: string
  readonly grossTotal: string
  readonly version: number
  readonly createdAt: string
}
export interface RetroLineDto {
  readonly month: string
  readonly paid: string
  readonly settled: string
  readonly gross: string
  readonly sgkBase: string
  readonly sgkEmployee: string
  readonly unemploymentEmployee: string
  readonly sgkEmployer: string
  readonly unemploymentEmployer: string
}
export interface RetroPersonDto {
  readonly employeeId: string
  readonly employeeNo: string
  readonly employeeName: string
  readonly oldWage: string
  readonly newWage: string
  readonly gross: string
  readonly lines: readonly RetroLineDto[]
}
export interface RetroRunDetailDto extends RetroRunDto {
  readonly people: readonly RetroPersonDto[]
}

/** İzin: payroll.retro-run.read */
export const PageRetroRuns = defineQuery<{ readonly grid: PageRequest }, PageResult<RetroRunDto>>('payroll.page-retro-runs.v1')
/** İzin: payroll.retro-run.read */
export const GetRetroRun = defineQuery<{ readonly id: string }, RetroRunDetailDto>('payroll.get-retro-run.v1')
/** İzin: payroll.retro-run.manage. Brüt ücretli personeli kesinleşmiş bordrolardan doldurur. */
export const CreateRetroRun = defineCommand<{ readonly fromMonth: string; readonly percent: string; readonly reason: string }, RetroRunDetailDto>('payroll.create-retro-run.v1')
/** İzin: payroll.retro-run.manage. Yeni ücretleri yazar ve farkı yeniden hesaplar. */
export const UpdateRetroRun = defineCommand<
  { readonly id: string; readonly version: number; readonly reason: string; readonly wages: ReadonlyArray<{ readonly employeeId: string; readonly newWage: string }> },
  RetroRunDetailDto
>('payroll.update-retro-run.v1')
/** İzin: payroll.retro-run.manage */
export const RemoveRetroPerson = defineCommand<{ readonly id: string; readonly employeeId: string }, RetroRunDetailDto>('payroll.remove-retro-person.v1')
/** İzin: payroll.retro-run.manage. Yalnızca taslak silinir. */
export const DeleteRetroRun = defineCommand<{ readonly id: string }, void>('payroll.delete-retro-run.v1')
/** İzin: payroll.retro-run.approve. Farkı yeniden hesaplar ve açık bordro dönemine bağlar. */
export const ApproveRetroRun = defineCommand<{ readonly id: string; readonly version: number }, RetroRunDetailDto>('payroll.approve-retro-run.v1')
/** İzin: payroll.retro-run.approve. Dönem açıkken farkı dönemden çıkarır. */
export const ReopenRetroRun = defineCommand<{ readonly id: string; readonly version: number }, RetroRunDetailDto>('payroll.reopen-retro-run.v1')
