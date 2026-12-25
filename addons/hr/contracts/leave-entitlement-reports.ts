/** İzin hak edişleri: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { LeaveEntitlementDto } from './leave-entitlement.ts'

/** İzin: hr.leave-entitlement.export. Bütün kayıtlar. */
export const ExportLeaveEntitlements = defineQuery<Record<string, never>, LeaveEntitlementDto[]>('hr.export-leave-entitlements.v1')
