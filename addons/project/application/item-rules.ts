/** Projeye bağlı kayıtların ortak kuralı: görülebilen ve açık proje. */
import { __ } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { visibleProject } from './access.ts'
import type { ProjectAppTables, ProjectRow } from './rows.ts'
import { isClosed } from './time.ts'

/** Proje bulunamaz ya da kapalıysa `issues` içine yazar. */
export async function openProject(t: ProjectAppTables, ctx: HandlerContext, projectId: string, issues: Array<{ path: string; message: string }>): Promise<ProjectRow | undefined> {
  const project = await t.projects.findOne({ id: projectId })
  if (!project || !(await visibleProject(ctx, t))(project)) {
    issues.push({ path: 'projectId', message: __('kayıt bulunamadı') })
    return undefined
  }
  if (isClosed(project)) issues.push({ path: 'projectId', message: __('proje kapalı; kayıt eklenemez ve değiştirilemez') })
  return project
}
