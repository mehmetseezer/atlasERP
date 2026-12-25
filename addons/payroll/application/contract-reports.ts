/**
 * Ücret tanımları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportContracts,
  type ContractDto,
} from '../contracts/index.ts'
import { toContract, type ContractRow } from './contract.ts'

const EXPORT = { permission: 'payroll.contract.export' } as const

export function contractReportQueryHandlers(table: ScopedTable<ContractRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ContractDto[]> = {
    query: ExportContracts,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toContract)
    },
  }
  return [all]
}
