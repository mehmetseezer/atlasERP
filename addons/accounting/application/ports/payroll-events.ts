/**
 * Muhasebenin bordro olaylarından okuduğu alanlar (Mimari Kitapçık 4.4). Olayı çözen uygulama
 * infrastructure/adapters/payroll.ts içindedir; biçim payroll sözleşmesinin alt kümesidir.
 */
import type { PayrollSource, SeveranceProvisionSource, TerminationSource } from '../../domain/posting.ts'

export interface PayrollPeriodDocument extends PayrollSource {
  readonly periodId: string
  readonly number: string
  readonly month: string
  readonly date: string
}

export interface TerminationDocument extends TerminationSource {
  readonly terminationId: string
  readonly number: string
  readonly lastDay: string
}

export interface SeveranceProvisionDocument extends SeveranceProvisionSource {
  readonly provisionId: string
  readonly number: string
  readonly month: string
  readonly date: string
}
