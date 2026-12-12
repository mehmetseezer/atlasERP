import { DateTime } from 'luxon'
import CsmBusinessCalendar, {
  type CalendarHoliday,
  type CalendarSpecialDay,
  type TimeInterval,
  type WeeklySchedule,
} from '../models/csm_business_calendar.ts'

export interface CalendarDefinition {
  timezone: string
  workingHours: WeeklySchedule
  holidays: CalendarHoliday[]
  specialDays: CalendarSpecialDay[]
}

const WEEKDAY_KEYS: Array<keyof WeeklySchedule> = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

export class BusinessCalendarService {
  /**
   * Resolves effective working intervals for a specific calendar date (in calendar's local timezone).
   * Priority: Special Working Day Override > Holiday (closed) > Weekly Schedule.
   */
  getDayIntervals(localDate: DateTime, calendar: CalendarDefinition): TimeInterval[] {
    const isoDate = localDate.toISODate()
    if (!isoDate) return []

    // 1. Special working day override (e.g. Saturday half-day or temporary override)
    const special = calendar.specialDays.find((s) => s.date === isoDate)
    if (special) {
      return [...special.intervals].sort((a, b) => a.start.localeCompare(b.start))
    }

    // 2. Public or company holiday
    const isHoliday = calendar.holidays.some((h) => h.date === isoDate)
    if (isHoliday) {
      return []
    }

    // 3. Regular weekly schedule (Luxon weekday: 1 = Monday .. 7 = Sunday)
    const key = WEEKDAY_KEYS[localDate.weekday - 1]
    const intervals = calendar.workingHours[key] || []
    return [...intervals].sort((a, b) => a.start.localeCompare(b.start))
  }

  private parseTimeOnDate(localDate: DateTime, hhmm: string): DateTime {
    const [hStr, mStr] = hhmm.split(':')
    return localDate.set({
      hour: Number(hStr || 0),
      minute: Number(mStr || 0),
      second: 0,
      millisecond: 0,
    })
  }

  /**
   * Adds `businessMinutes` starting from `start` using timezone- and DST-aware calendar intervals.
   * Never uses naive wall-clock addition.
   */
  addBusinessMinutes(
    start: DateTime,
    businessMinutes: number,
    calendar: CalendarDefinition
  ): DateTime {
    const zone = calendar.timezone || 'Europe/Istanbul'
    let cursor: DateTime = start.setZone(zone)
    let remainingMs = Math.max(0, Math.round(businessMinutes * 60_000))

    if (remainingMs === 0) return cursor

    // Safety cap: 3660 calendar days (10 years) to prevent infinite loops on empty calendars
    for (let dayGuard = 0; dayGuard < 3660; dayGuard++) {
      const intervals = this.getDayIntervals(cursor, calendar)

      for (const interval of intervals) {
        const winStart = this.parseTimeOnDate(cursor, interval.start)
        let winEnd = this.parseTimeOnDate(cursor, interval.end)

        // Support overnight intervals crossing midnight (e.g., 22:00 -> 06:00 next day)
        if (winEnd <= winStart) {
          winEnd = winEnd.plus({ days: 1 })
        }
        if (cursor >= winEnd) continue

        const effectiveStart = cursor < winStart ? winStart : cursor
        // Use exact UTC millisecond diff so DST spring-forward / fall-back hours are exact!
        const availableMs = winEnd.toMillis() - effectiveStart.toMillis()

        if (remainingMs <= availableMs) {
          return DateTime.fromMillis(effectiveStart.toMillis() + remainingMs, { zone })
        }

        remainingMs -= availableMs
        cursor = winEnd
      }

      // Advance to start of next local day
      cursor = cursor.plus({ days: 1 }).startOf('day')
    }

    throw new Error('Çalışma takviminde geçerli iş saati aralığı bulunamadı.')
  }

  /**
   * Computes exact elapsed business minutes between `start` and `end` (DST & timezone aware).
   */
  diffBusinessMinutes(start: DateTime, end: DateTime, calendar: CalendarDefinition): number {
    if (end.toMillis() <= start.toMillis()) return 0

    const zone = calendar.timezone || 'Europe/Istanbul'
    let cursor: DateTime = start.setZone(zone)
    const endLocal = end.setZone(zone)
    let totalMs = 0

    for (let dayGuard = 0; dayGuard < 3660; dayGuard++) {
      if (cursor.toMillis() >= endLocal.toMillis()) break

      const intervals = this.getDayIntervals(cursor, calendar)
      for (const interval of intervals) {
        const winStart = this.parseTimeOnDate(cursor, interval.start)
        const winEnd = this.parseTimeOnDate(cursor, interval.end)
        if (winEnd <= winStart) continue

        const overlapStart = Math.max(cursor.toMillis(), winStart.toMillis())
        const overlapEnd = Math.min(endLocal.toMillis(), winEnd.toMillis())
        if (overlapEnd > overlapStart) {
          totalMs += overlapEnd - overlapStart
        }
      }

      cursor = cursor.plus({ days: 1 }).startOf('day')
    }

    return Math.round(totalMs / 60_000)
  }

  toDefinition(model: CsmBusinessCalendar): CalendarDefinition {
    return {
      timezone: model.timezone,
      workingHours: model.workingHours,
      holidays: model.holidays,
      specialDays: model.specialDays,
    }
  }

  async ensureDefaultCalendar(companyId: number): Promise<CsmBusinessCalendar> {
    const existing = await CsmBusinessCalendar.query()
      .where('company_id', companyId)
      .where('is_default', true)
      .first()
    if (existing) return existing

    return CsmBusinessCalendar.create({
      companyId,
      name: 'Standart Mesai Takvimi (09:00-18:00)',
      timezone: 'Europe/Istanbul',
      isDefault: true,
      workingHoursJson: JSON.stringify({
        mon: [
          { start: '09:00', end: '12:00' },
          { start: '13:00', end: '18:00' },
        ],
        tue: [
          { start: '09:00', end: '12:00' },
          { start: '13:00', end: '18:00' },
        ],
        wed: [
          { start: '09:00', end: '12:00' },
          { start: '13:00', end: '18:00' },
        ],
        thu: [
          { start: '09:00', end: '12:00' },
          { start: '13:00', end: '18:00' },
        ],
        fri: [
          { start: '09:00', end: '12:00' },
          { start: '13:00', end: '18:00' },
        ],
        sat: [],
        sun: [],
      }),
      holidaysJson: '[]',
      specialDaysJson: '[]',
    })
  }
}

export default new BusinessCalendarService()
