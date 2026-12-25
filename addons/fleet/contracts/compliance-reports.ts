/** Yasal takip: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ComplianceDto } from './compliance.ts'

/** İzin: fleet.compliance.export. Bütün kayıtlar. */
export const ExportCompliances = defineQuery<Record<string, never>, ComplianceDto[]>('fleet.export-compliances.v1')
