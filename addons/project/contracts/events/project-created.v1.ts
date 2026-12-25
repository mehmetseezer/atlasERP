/**
 * Integration event sözleşmesi: project.project-created.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface ProjectCreatedV1Payload {
  readonly projectId: string
  readonly code: string
  readonly name: string
  readonly partnerId?: string
  readonly managerUserId: string
}

export const ProjectCreatedV1 = defineEvent<ProjectCreatedV1Payload>('project.project-created.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseProjectCreatedV1(payload: unknown): ProjectCreatedV1Payload {
  const v = (payload ?? {}) as Partial<ProjectCreatedV1Payload>
  if (typeof v.projectId !== 'string' || v.projectId.length === 0) throw new Error('projectId boş olmayan metin olmalı')
  if (typeof v.code !== 'string' || v.code.length === 0) throw new Error('code boş olmayan metin olmalı')
  if (typeof v.name !== 'string' || v.name.length === 0) throw new Error('name boş olmayan metin olmalı')
  if (v.partnerId !== undefined && typeof v.partnerId !== 'string') throw new Error('partnerId metin olmalı')
  if (typeof v.managerUserId !== 'string' || v.managerUserId.length === 0) throw new Error('managerUserId boş olmayan metin olmalı')
  return {
    projectId: v.projectId!,
    code: v.code!,
    name: v.name!,
    ...(v.partnerId !== undefined ? { partnerId: v.partnerId } : {}),
    managerUserId: v.managerUserId!,
  }
}
