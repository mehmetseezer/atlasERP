/** İskonto anlaşmaları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { DiscountAgreementDto } from './discount-agreement.ts'

/** İzin: sales.discount-agreement.export. Bütün kayıtlar. */
export const ExportDiscountAgreements = defineQuery<Record<string, never>, DiscountAgreementDto[]>('sales.export-discount-agreements.v1')
