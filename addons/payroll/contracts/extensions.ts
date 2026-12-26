/** Bordronun genişleme noktaları. Bordro katkı yapanı bilmez; accounting dönem kilidini ve muhasebe kaydını buradan verir (ADR-0032). */
import { defineDecisionPoint, definePanelSlot } from '@atlas/sdk'

/** Kapalı muhasebe dönemine tarihli bordro ve çıkış hesabı kesinleştirilemez, geri alınamaz. */
export const CanPostPayrollOnDate = defineDecisionPoint<{
  /** Muhasebe tarihi: bordroda ayın son günü, çıkış hesabında son çalışma günü */
  readonly date: string
  readonly periodId?: string
  readonly terminationId?: string
}>('payroll.can-post-on-date')

/** Bordro dönemi ekranında başka modüllerin paneli */
export const PayrollPeriodPanel = definePanelSlot<{
  readonly periodId: string
  readonly status: string
}>('payroll.period-panel')

/** Çıkış hesabı ekranında başka modüllerin paneli */
export const TerminationPanel = definePanelSlot<{
  readonly terminationId: string
  readonly status: string
}>('payroll.termination-panel')

/** Kıdem karşılığı ekranında başka modüllerin paneli */
export const SeveranceProvisionPanel = definePanelSlot<{
  readonly provisionId: string
}>('payroll.severance-provision-panel')
