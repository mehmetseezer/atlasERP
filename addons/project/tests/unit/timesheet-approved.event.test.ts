/** project.timesheet-approved.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseTimesheetApprovedV1 } from '../../contracts/events/timesheet-approved.v1.ts'

describe('project.timesheet-approved.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseTimesheetApprovedV1({ timesheetId: 'Örnek Timesheet id', projectId: 'Örnek Project id', taskId: 'Örnek Task id', userId: 'Örnek User id', workDate: '2026-01-31', hours: '12.5', billable: true })).toEqual({ timesheetId: 'Örnek Timesheet id', projectId: 'Örnek Project id', taskId: 'Örnek Task id', userId: 'Örnek User id', workDate: '2026-01-31', hours: '12.5', billable: true })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseTimesheetApprovedV1({ ...{ timesheetId: 'Örnek Timesheet id', projectId: 'Örnek Project id', taskId: 'Örnek Task id', userId: 'Örnek User id', workDate: '2026-01-31', hours: '12.5', billable: true }, timesheetId: undefined })).toThrow()
  })
})
