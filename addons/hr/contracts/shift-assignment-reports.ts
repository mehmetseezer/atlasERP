/** Vardiya atamaları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ShiftAssignmentDto } from './shift-assignment.ts'

/** İzin: hr.shift-assignment.export. Bütün kayıtlar. */
export const ExportShiftAssignments = defineQuery<Record<string, never>, ShiftAssignmentDto[]>('hr.export-shift-assignments.v1')
