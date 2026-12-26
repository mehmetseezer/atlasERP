/**
 * İskonto anlaşmaları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportDiscountAgreements,
  type DiscountAgreementDto,
} from '../contracts/index.ts'
import { toDiscountAgreement, type DiscountAgreementRow } from './discount-agreement.ts'

const EXPORT = { permission: 'sales.discount-agreement.export' } as const

export function discountAgreementReportQueryHandlers(table: ScopedTable<DiscountAgreementRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, DiscountAgreementDto[]> = {
    query: ExportDiscountAgreements,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toDiscountAgreement)
    },
  }
  return [all]
}
