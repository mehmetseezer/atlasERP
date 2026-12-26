/** Sabit kıymetlerin genişleme noktaları; accounting dönem kilidini ve muhasebe kaydını buradan verir (ADR-0034). */
import { defineDecisionPoint, definePanelSlot } from '@atlas/sdk'

/** Kapalı muhasebe dönemine amortisman ve elden çıkarma kesinleştirilemez. */
export const CanPostAssetOnDate = defineDecisionPoint<{ readonly date: string }>('assets.can-post-on-date')

/** Amortisman çalıştırması ekranında başka modüllerin paneli */
export const DepreciationRunPanel = definePanelSlot<{ readonly runId: string; readonly status: string }>('assets.depreciation-run-panel')

/** Elden çıkarma ekranında başka modüllerin paneli */
export const DisposalPanel = definePanelSlot<{ readonly disposalId: string; readonly status: string }>('assets.disposal-panel')
