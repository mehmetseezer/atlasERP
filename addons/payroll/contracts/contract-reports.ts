/** Ücret tanımları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ContractDto } from './contract.ts'

/** İzin: payroll.contract.export. Bütün kayıtlar. */
export const ExportContracts = defineQuery<Record<string, never>, ContractDto[]>('payroll.export-contracts.v1')
