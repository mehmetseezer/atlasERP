/** Aday puanını tazeleyen iş; aday, aktivite ve kural komutları çağırır, application/lead-scoring.ts yapar. */
import type { HandlerContext } from '@atlas/sdk'

/** Puana etki eden aday kolonları */
export interface ScoredLead {
  readonly id: string
  readonly number: string
  readonly title: string
  readonly status: string
  readonly owner_id: string | null
  readonly score: number | null
  readonly source_id: string | null
  readonly industry: string | null
  readonly company_size: string | null
  readonly email: string
  readonly phone: string
  readonly consent_marketing: number
}

export interface LeadScorer {
  /** Adayın puanını günceller ve yeni hâlini döner. Sürüm artmaz: açık formu bozmaz. */
  refresh<T extends ScoredLead>(ctx: HandlerContext, lead: T): Promise<T>
  refreshById(ctx: HandlerContext, ids: ReadonlyArray<string | null>): Promise<void>
  /** Kural değişince bütün açık adaylar */
  refreshAll(ctx: HandlerContext): Promise<void>
}
