import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export interface TimeInterval {
  start: string // HH:mm
  end: string // HH:mm
}

export type WeeklySchedule = Record<
  'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun',
  TimeInterval[]
>

export interface CalendarHoliday {
  date: string // YYYY-MM-DD
  name: string
  type: 'public' | 'company'
}

export interface CalendarSpecialDay {
  date: string // YYYY-MM-DD
  intervals: TimeInterval[]
  reason: string
}

export default class CsmBusinessCalendar extends BaseModel {
  static table = 'csm_business_calendars'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare name: string

  @column()
  declare timezone: string

  @column()
  declare isDefault: boolean

  @column()
  declare workingHoursJson: string

  @column()
  declare holidaysJson: string

  @column()
  declare specialDaysJson: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  get workingHours(): WeeklySchedule {
    const fallback: WeeklySchedule = {
      mon: [{ start: '09:00', end: '18:00' }],
      tue: [{ start: '09:00', end: '18:00' }],
      wed: [{ start: '09:00', end: '18:00' }],
      thu: [{ start: '09:00', end: '18:00' }],
      fri: [{ start: '09:00', end: '18:00' }],
      sat: [],
      sun: [],
    }
    try {
      return {
        ...fallback,
        ...(JSON.parse(this.workingHoursJson || '{}') as Partial<WeeklySchedule>),
      }
    } catch {
      return fallback
    }
  }

  get holidays(): CalendarHoliday[] {
    try {
      const parsed = JSON.parse(this.holidaysJson || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  get specialDays(): CalendarSpecialDay[] {
    try {
      const parsed = JSON.parse(this.specialDaysJson || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
}
