/** Sürücü atamaları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { AssignmentDto } from './assignment.ts'

/** İzin: fleet.assignment.export. Bütün kayıtlar. */
export const ExportAssignments = defineQuery<Record<string, never>, AssignmentDto[]>('fleet.export-assignments.v1')
