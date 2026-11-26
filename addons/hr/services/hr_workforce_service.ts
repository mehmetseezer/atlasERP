import { DateTime } from 'luxon'
import HrShift, { type HrShiftType } from '../models/hr_shift.ts'
import HrShiftAssignment from '../models/hr_shift_assignment.ts'
import HrPublicHoliday from '../models/hr_public_holiday.ts'

/**
 * Workforce Scheduling & Calendar Service:
 * - Shift templates & employee shift assignment
 * - Public holiday calendar management
 * - Working-days calculator (excludes weekends + public holidays, supports half-days)
 */
class HrWorkforceService {
  async createShift(input: {
    name: string
    code: string
    startTime: string
    endTime: string
    breakMinutes?: number
    workDays?: number[]
    shiftType?: HrShiftType
    color?: string
    companyId?: number | null
  }): Promise<HrShift> {
    return HrShift.create({
      name: input.name.trim(),
      code: input.code.trim().toUpperCase(),
      startTime: input.startTime || '09:00',
      endTime: input.endTime || '18:00',
      breakMinutes: Math.max(0, Number(input.breakMinutes ?? 60)),
      workDays: JSON.stringify(input.workDays?.length ? input.workDays : [1, 2, 3, 4, 5]),
      shiftType: input.shiftType || 'day',
      color: input.color || '#0ea5e9',
      isActive: true,
      companyId: input.companyId ?? null,
    })
  }

  async assignShift(input: {
    employeeId: number
    shiftId: number
    startDate: string
    endDate?: string | null
    notes?: string | null
    companyId?: number | null
  }): Promise<HrShiftAssignment> {
    if (input.endDate && input.endDate < input.startDate) {
      throw new Error('Vardiya bitiş tarihi başlangıç tarihinden önce olamaz.')
    }
    return HrShiftAssignment.create({
      employeeId: input.employeeId,
      shiftId: input.shiftId,
      startDate: input.startDate,
      endDate: input.endDate || null,
      notes: input.notes || null,
      companyId: input.companyId ?? null,
    })
  }

  async createPublicHoliday(input: {
    name: string
    holidayDate: string
    isHalfDay?: boolean
    isRecurring?: boolean
    companyId?: number | null
  }): Promise<HrPublicHoliday> {
    const year = Number(input.holidayDate.slice(0, 4)) || new Date().getFullYear()
    return HrPublicHoliday.create({
      name: input.name.trim(),
      holidayDate: input.holidayDate,
      year,
      isHalfDay: Boolean(input.isHalfDay),
      isRecurring: Boolean(input.isRecurring),
      companyId: input.companyId ?? null,
    })
  }

  /**
   * Calculate business working days between `startDate` and `endDate` (inclusive),
   * automatically excluding Saturday/Sunday and configured public holidays.
   */
  async calculateWorkingDays(startDate: string, endDate: string): Promise<number> {
    const start = DateTime.fromISO(startDate).startOf('day')
    const end = DateTime.fromISO(endDate).startOf('day')
    if (!start.isValid || !end.isValid || end < start) return 0

    const holidays = await HrPublicHoliday.query()
      .where('holiday_date', '>=', startDate)
      .where('holiday_date', '<=', endDate)

    const holidayMap = new Map<string, boolean>()
    for (const h of holidays) {
      holidayMap.set(h.holidayDate, h.isHalfDay)
    }

    let workingDays = 0
    let cursor = start
    while (cursor <= end) {
      // Luxon weekday: 1 = Mon .. 5 = Fri, 6 = Sat, 7 = Sun
      if (cursor.weekday <= 5) {
        const iso = cursor.toISODate()!
        if (holidayMap.has(iso)) {
          if (holidayMap.get(iso)) workingDays += 0.5
        } else {
          workingDays += 1
        }
      }
      cursor = cursor.plus({ days: 1 })
    }

    return workingDays
  }
}

export const hrWorkforceService = new HrWorkforceService()
export default hrWorkforceService
