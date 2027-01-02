/** Mali yıl, dönem ve dönem kilidi sözleşmeleri. */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type PeriodStatusDto = 'open' | 'soft_locked' | 'locked'

export interface PeriodDto {
  readonly id: string
  /** "Mart 2026" */
  readonly name: string
  readonly month: number
  readonly startDate: string
  readonly endDate: string
  readonly status: PeriodStatusDto
  /** Dönem açıkken ayrıca kilitlenen kaynak modüller */
  readonly lockedModules: readonly string[]
  readonly entryCount: number
  readonly draftCount: number
  readonly version: number
}

export interface FiscalYearDto {
  readonly id: string
  readonly year: number
  readonly startDate: string
  readonly endDate: string
  readonly status: 'open' | 'closing' | 'closed'
  /** Maliyet hesapları seçeneği: 7/A ya da 7/B */
  readonly costSet: '7A' | '7B'
  readonly periods: readonly PeriodDto[]
  readonly version: number
}

/** Yeniden eskiye */
export const ListFiscalYears = defineQuery<Record<string, never>, FiscalYearDto[]>('accounting.list-fiscal-years.v1')
/** İzin: accounting.workspace.read */
export const GetFiscalYear = defineQuery<{ readonly id: string }, FiscalYearDto>('accounting.get-fiscal-year.v1')
/** 12 aylık dönemi açar; ilk mali yılda Tek Düzen Hesap Planı'nı da yükler. */
export const OpenFiscalYear = defineCommand<{ readonly year: number; readonly costSet: '7A' | '7B' }, FiscalYearDto>(
  'accounting.open-fiscal-year.v1'
)
/** Yılda fiş varken değiştirilemez (iş kuralı 11). */
export const ChangeCostSet = defineCommand<
  { readonly id: string; readonly version: number; readonly costSet: '7A' | '7B' },
  FiscalYearDto
>('accounting.change-cost-set.v1')

/** `modules` verilirse dönem açık kalır, yalnızca o modüllerin kaydı kapanır. */
export const LockPeriod = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly mode: 'soft' | 'full' | 'modules'
    readonly modules?: readonly string[]
    /** Tam kilitte, aynı yılın hiç fişi olmayan önceki aylarını da kilitler; yevmiye numaraları ancak kesintisiz kilitte kesinleşir */
    readonly withEmpty?: boolean
  },
  void
>('accounting.lock-period.v1')
export const ReopenPeriod = defineCommand<
  { readonly id: string; readonly version: number; readonly reason: string },
  void
>('accounting.reopen-period.v1')

export interface PeriodCheckDto {
  readonly open: boolean
  /** `undefined`: bu tarih için mali yıl açılmamış (kaynak modülleri engellemez) */
  readonly status: PeriodStatusDto | 'undefined'
  /** `open` false ise gerekçe */
  readonly reason: string
}
/** Kaynak modülün (ör. `finance`) bu tarihe kayıt yapıp yapamayacağı; çağıran kullanıcıya göre yanıt verir. */
export const IsPeriodOpen = defineQuery<{ readonly date: string; readonly module?: string }, PeriodCheckDto>(
  'accounting.is-period-open.v1'
)
