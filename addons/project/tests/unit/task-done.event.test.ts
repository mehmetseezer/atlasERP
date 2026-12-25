/** project.task-done.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseTaskDoneV1 } from '../../contracts/events/task-done.v1.ts'

describe('project.task-done.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseTaskDoneV1({ taskId: 'Örnek Task id', projectId: 'Örnek Project id', assigneeId: 'Örnek Assignee id' })).toEqual({ taskId: 'Örnek Task id', projectId: 'Örnek Project id', assigneeId: 'Örnek Assignee id' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseTaskDoneV1({ ...{ taskId: 'Örnek Task id', projectId: 'Örnek Project id', assigneeId: 'Örnek Assignee id' }, taskId: undefined })).toThrow()
  })
})
