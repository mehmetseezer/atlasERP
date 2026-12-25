/**
 * İzin hak edişleri: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportLeaveEntitlements,
  type LeaveEntitlementDto,
} from '../contracts/index.ts'
import { toLeaveEntitlement, type LeaveEntitlementRow } from './leave-entitlement.ts'

const EXPORT = { permission: 'hr.leave-entitlement.export' } as const

export function leaveEntitlementReportQueryHandlers(table: ScopedTable<LeaveEntitlementRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, LeaveEntitlementDto[]> = {
    query: ExportLeaveEntitlements,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['granted_on', 'desc']] })).map(toLeaveEntitlement)
    },
  }
  return [all]
}
