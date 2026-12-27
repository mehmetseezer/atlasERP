/** Bordro dönemleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface PeriodDto {
  readonly id: string
  readonly number: string
  readonly month: string
  readonly paymentDate: string | null
  readonly employeeCount: number | null
  readonly grossTotal: string | null
  readonly netTotal: string | null
  readonly costTotal: string | null
  readonly postedOn: string | null
  readonly reverseReason: string
  readonly notes: string
  readonly status: PeriodStatus
  /** Bekleyen onay talebi (base) */
  readonly approvalRequestId: string | null
  /** Son onay reddedildiyse ya da geri çekildiyse nedeni */
  readonly approvalNote: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface PeriodInput {
  readonly month: string
  readonly paymentDate?: string
  readonly notes?: string
}

/** İzin: payroll.period.read */
export const ListPeriods = defineQuery<Record<string, never>, PeriodDto[]>('payroll.list-periods.v1')
/** İzin: payroll.period.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePeriods = defineQuery<{ readonly grid: PageRequest }, PageResult<PeriodDto>>('payroll.page-periods.v1')
/** İzin: payroll.period.read */
export const GetPeriod = defineQuery<{ readonly id: string }, PeriodDto>('payroll.get-period.v1')
/** İzin: payroll.period.create */
export const CreatePeriod = defineCommand<PeriodInput, PeriodDto>('payroll.create-period.v1')
/** İzin: payroll.period.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdatePeriod = defineCommand<
  PeriodInput & { readonly id: string; readonly version: number },
  PeriodDto
>('payroll.update-period.v1')
/** İzin: payroll.period.delete */
export const DeletePeriod = defineCommand<{ readonly id: string }, void>('payroll.delete-period.v1')

export type PeriodStatus = 'open' | 'calculated' | 'pending_approval' | 'approved' | 'posted'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const PeriodMachine = translated({
  initial: 'open',
  states: [
    { id: 'open', label: 'Açık' },
    { id: 'calculated', label: 'Hesaplandı', tone: 'info' },
    { id: 'pending_approval', label: 'Onay bekliyor', tone: 'warning', aside: true },
    { id: 'approved', label: 'Onaylandı', tone: 'info' },
    { id: 'posted', label: 'Kesinleşti', tone: 'success' },
  ],
  transitions: [
    { id: 'calculate', label: 'Hesapla', from: ['open'], to: 'calculated', group: 'Süreç' },
    { id: 'reopen', label: 'Girişlere geri dön', from: ['calculated', 'approved'], to: 'open', group: 'Süreç' },
    { id: 'approve', label: 'Onayla', from: ['calculated'], to: 'approved', group: 'Onay' },
    { id: 'post', label: 'Kesinleştir', from: ['approved'], to: 'posted', group: 'Süreç' },
    { id: 'reverse', label: 'Kesinleşmeyi geri al', from: ['posted'], to: 'calculated', group: 'Süreç' },
  ],
} as const satisfies {
  initial: PeriodStatus
  states: ReadonlyArray<{ id: PeriodStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly PeriodStatus[]; to: PeriodStatus; group: string }>
})

/** İzin: payroll.period.calculate. Hesapla: open → calculated */
export const CalculatePeriod = defineCommand<{ readonly id: string; readonly version: number }, PeriodDto>(
  'payroll.calculate-period.v1'
)

/** İzin: payroll.period.reopen. Girişlere geri dön: calculated | approved → open */
export const ReopenPeriod = defineCommand<{ readonly id: string; readonly version: number }, PeriodDto>(
  'payroll.reopen-period.v1'
)

/** İzin: payroll.period.approve. Onayla: calculated → approved */
export const ApprovePeriod = defineCommand<{ readonly id: string; readonly version: number }, PeriodDto>(
  'payroll.approve-period.v1'
)

/** İzin: payroll.period.post. Kesinleştir: approved → posted */
export const PostPeriod = defineCommand<{ readonly id: string; readonly version: number }, PeriodDto>(
  'payroll.post-period.v1'
)

/** İzin: payroll.period.reverse. Kesinleşmeyi geri al: posted → calculated */
export const ReversePeriod = defineCommand<{ readonly id: string; readonly version: number; readonly reverseReason: string }, PeriodDto>(
  'payroll.reverse-period.v1'
)
export interface PeriodTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.period.read. Kaydın geçmişi, en yeni önce. */
export const GetPeriodTimeline = defineQuery<{ readonly id: string }, PeriodTimelineItem[]>('payroll.get-period-timeline.v1')
