/**
 * Integration event sözleşmesi: project.task-done.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface TaskDoneV1Payload {
  readonly taskId: string
  readonly projectId: string
  readonly assigneeId?: string
}

export const TaskDoneV1 = defineEvent<TaskDoneV1Payload>('project.task-done.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseTaskDoneV1(payload: unknown): TaskDoneV1Payload {
  const v = (payload ?? {}) as Partial<TaskDoneV1Payload>
  if (typeof v.taskId !== 'string' || v.taskId.length === 0) throw new Error('taskId boş olmayan metin olmalı')
  if (typeof v.projectId !== 'string' || v.projectId.length === 0) throw new Error('projectId boş olmayan metin olmalı')
  if (v.assigneeId !== undefined && typeof v.assigneeId !== 'string') throw new Error('assigneeId metin olmalı')
  return {
    taskId: v.taskId!,
    projectId: v.projectId!,
    ...(v.assigneeId !== undefined ? { assigneeId: v.assigneeId } : {}),
  }
}
