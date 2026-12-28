/**
 * Projeler: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { ProjectCreatedV1, ProjectClosedV1, type ProjectDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type ProjectSignal = 'create' | 'update' | 'start' | 'hold' | 'close' | 'cancel'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: ProjectDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.code, record.name].filter(Boolean).join(' · '),
      link: `/project/projects/${record.id}`,
      resource: { type: 'project.project', id: record.id },
    })
}

export async function signalProject(ctx: HandlerContext, on: ProjectSignal, after: ProjectDto, before?: ProjectDto): Promise<void> {
  if (on === 'create')
    ctx.publish(ProjectCreatedV1, { projectId: after.id, code: after.code, name: after.name, ...(after.partnerId !== null ? { partnerId: after.partnerId } : {}), managerUserId: after.managerUserId }, { aggregateId: after.id })
  if (on === 'close')
    ctx.publish(ProjectClosedV1, { projectId: after.id, code: after.code, ...(after.partnerId !== null ? { partnerId: after.partnerId } : {}) }, { aggregateId: after.id })
  if (on === 'create') await notify(ctx, [after.managerUserId], 'project.project-manager-assigned', sourceText('Size yeni proje verildi'), after)
  if (before && before.managerUserId !== after.managerUserId) await notify(ctx, [before.managerUserId, after.managerUserId], 'project.project-manager-changed', sourceText('Projenin yöneticisi değişti'), after)
}

/** Hazırlıkta atanan işlerden ekip, proje başlayınca tek bildirimle haberdar olur. */
export const signalStart = (ctx: HandlerContext, project: ProjectDto, team: readonly string[]): Promise<void> =>
  notify(ctx, [project.managerUserId, ...team], 'project.project-started', sourceText('Yer aldığınız proje başladı'), project)
