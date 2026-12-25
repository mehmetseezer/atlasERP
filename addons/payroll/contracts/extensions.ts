/** Bordronun genişleme noktaları. Bordro katkı yapanı bilmez; accounting dönem kilidini ve muhasebe kaydını buradan verir (ADR-0032). */
import { defineDecisionPoint, definePanelSlot } from '@atlas/sdk'

/** Kapalı muhasebe dönemine tarihli bordro kesinleştirilemez ve geri alınamaz. */
export const CanPostPayrollOnDate = defineDecisionPoint<{
  /** Muhasebe tarihi: ayın son günü */
  readonly date: string
  readonly periodId: string
}>('payroll.can-post-on-date')

/** Bordro dönemi ekranında başka modüllerin paneli */
export const PayrollPeriodPanel = definePanelSlot<{
  readonly periodId: string
  readonly status: string
}>('payroll.period-panel')
