/** Aday puanının dökümü ve sıcak aday eşiği. Kurallar scoring-rule kaydıdır, eşik CRM ayarlarındadır. */
import { defineQuery } from '@atlas/sdk'

export interface LeadScoringDto {
  /** Etkin kural varsa puanı sistem hesaplar, elle girilmez */
  readonly automatic: boolean
  readonly hotScore: number
}
/** İzin: crm.lead.read */
export const GetLeadScoring = defineQuery<Record<string, never>, LeadScoringDto>('crm.get-lead-scoring.v1')

export interface LeadScoreDto extends LeadScoringDto {
  readonly hot: boolean
  readonly parts: ReadonlyArray<{ readonly name: string; readonly points: number }>
}
/** İzin: crm.lead.read. Adayın puanını oluşturan kurallar. */
export const GetLeadScore = defineQuery<{ readonly id: string }, LeadScoreDto>('crm.get-lead-score.v1')
