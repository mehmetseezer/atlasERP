/** Vardiyalar: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ShiftDto } from './shift.ts'

/** İzin: pos.shift.export. Bütün kayıtlar. */
export const ExportShifts = defineQuery<Record<string, never>, ShiftDto[]>('pos.export-shifts.v1')
