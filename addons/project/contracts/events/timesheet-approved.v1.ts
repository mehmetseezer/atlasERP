/**
 * Integration event sözleşmesi: project.timesheet-approved.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface TimesheetApprovedV1Payload {
  readonly timesheetId: string
  readonly projectId: string
  readonly taskId?: string
  readonly userId: string
  readonly workDate: string
  readonly hours: string
  readonly billable: boolean
}

export const TimesheetApprovedV1 = defineEvent<TimesheetApprovedV1Payload>('project.timesheet-approved.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseTimesheetApprovedV1(payload: unknown): TimesheetApprovedV1Payload {
  const v = (payload ?? {}) as Partial<TimesheetApprovedV1Payload>
  if (typeof v.timesheetId !== 'string' || v.timesheetId.length === 0) throw new Error('timesheetId boş olmayan metin olmalı')
  if (typeof v.projectId !== 'string' || v.projectId.length === 0) throw new Error('projectId boş olmayan metin olmalı')
  if (v.taskId !== undefined && typeof v.taskId !== 'string') throw new Error('taskId metin olmalı')
  if (typeof v.userId !== 'string' || v.userId.length === 0) throw new Error('userId boş olmayan metin olmalı')
  if (typeof v.workDate !== 'string') throw new Error('workDate metin olmalı')
  if (typeof v.hours !== 'string') throw new Error('hours metin olmalı')
  if (typeof v.billable !== 'boolean') throw new Error('billable mantıksal değer olmalı')
  return {
    timesheetId: v.timesheetId!,
    projectId: v.projectId!,
    ...(v.taskId !== undefined ? { taskId: v.taskId } : {}),
    userId: v.userId!,
    workDate: v.workDate!,
    hours: v.hours!,
    billable: v.billable!,
  }
}
