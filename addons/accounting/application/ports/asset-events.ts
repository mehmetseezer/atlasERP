/** Muhasebenin sabit kıymet olaylarından okuduğu alanlar; biçim assets sözleşmesinin alt kümesidir. */
import type { DepreciationSource, DisposalSource, RevaluationSource } from '../../domain/posting.ts'

export interface DepreciationDocument extends DepreciationSource {
  /** YYYY-AA */
  readonly period: string
  readonly sourceId: string
  readonly sourceNo?: string
}

export interface AssetDisposalDocument extends DisposalSource {
  readonly disposalId: string
  readonly number?: string
  readonly date: string
  readonly costCenter?: string
}

export interface AssetRevaluationDocument extends RevaluationSource {
  readonly revaluationId: string
  readonly number: string
  readonly date: string
  readonly rate: string
}
