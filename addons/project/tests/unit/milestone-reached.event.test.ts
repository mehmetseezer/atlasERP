/** project.milestone-reached.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseMilestoneReachedV1 } from '../../contracts/events/milestone-reached.v1.ts'

describe('project.milestone-reached.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseMilestoneReachedV1({ milestoneId: 'm-1', projectId: 'p-1', name: 'Teslim' })).toEqual({ milestoneId: 'm-1', projectId: 'p-1', name: 'Teslim' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseMilestoneReachedV1({ ...{ milestoneId: 'm-1', projectId: 'p-1', name: 'Teslim' }, milestoneId: undefined })).toThrow()
  })
})
