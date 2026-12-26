/**
 * Integration event sözleşmesi: project.milestone-reached.v1 (Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface MilestoneReachedV1Payload {
  readonly milestoneId: string
  readonly projectId: string
  readonly name: string
}

export const MilestoneReachedV1 = defineEvent<MilestoneReachedV1Payload>('project.milestone-reached.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseMilestoneReachedV1(payload: unknown): MilestoneReachedV1Payload {
  const v = (payload ?? {}) as Partial<MilestoneReachedV1Payload>
  for (const key of ['milestoneId', 'projectId', 'name'] as const)
    if (typeof v[key] !== 'string' || v[key].length === 0) throw new Error(`${key} boş olmayan metin olmalı`)
  return { milestoneId: v.milestoneId!, projectId: v.projectId!, name: v.name! }
}
