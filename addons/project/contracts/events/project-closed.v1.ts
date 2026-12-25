/**
 * Integration event sözleşmesi: project.project-closed.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface ProjectClosedV1Payload {
  readonly projectId: string
  readonly code: string
  readonly partnerId?: string
}

export const ProjectClosedV1 = defineEvent<ProjectClosedV1Payload>('project.project-closed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseProjectClosedV1(payload: unknown): ProjectClosedV1Payload {
  const v = (payload ?? {}) as Partial<ProjectClosedV1Payload>
  if (typeof v.projectId !== 'string' || v.projectId.length === 0) throw new Error('projectId boş olmayan metin olmalı')
  if (typeof v.code !== 'string' || v.code.length === 0) throw new Error('code boş olmayan metin olmalı')
  if (v.partnerId !== undefined && typeof v.partnerId !== 'string') throw new Error('partnerId metin olmalı')
  return {
    projectId: v.projectId!,
    code: v.code!,
    ...(v.partnerId !== undefined ? { partnerId: v.partnerId } : {}),
  }
}
