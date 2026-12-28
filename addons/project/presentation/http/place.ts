/**
 * Kaydın projedeki yeri. Görev, zaman, kilometre taşı, hakediş, masraf ve ekip kayıtları projenin parçasıdır: sayfa yolu
 * projeden geçer, geri ve kaydet düğmeleri projenin ilgili sekmesine döner.
 */
import { AuthorizationError, NotFoundError, __, translated } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { GetProject } from '../../contracts/index.ts'
import { str } from './form-errors.ts'

const TABS = translated({
  tasks: { label: 'Görevler' },
  plan: { label: 'Plan' },
  team: { label: 'Ekip' },
  time: { label: 'Zaman' },
  billing: { label: 'Faturalama' },
} as const)
export type ProjectTab = keyof typeof TABS

export interface Place {
  /** Geri ve vazgeç düğmelerinin adresi */
  readonly back: string
  readonly crumbs: ReadonlyArray<{ readonly label: string; readonly url?: string }>
}

export const tabUrl = (ctx: HttpRequestContext, projectId: string, tab: ProjectTab) => ctx.url(`projects.${tab}`, { id: projectId })

/** Projesi bilinmeyen ya da görülemeyen kayıt kendi listesine döner. */
export async function placeOf(ctx: HttpRequestContext, projectId: string | undefined, tab: ProjectTab, list: { readonly route: string; readonly label: string }): Promise<Place> {
  const url = ctx.url(list.route)
  const outside = { back: url, crumbs: [{ label: __('Proje') }, { label: list.label, url }] }
  if (!projectId) return outside
  try {
    const project = await ctx.queries.ask(GetProject, { id: projectId })
    const back = tabUrl(ctx, projectId, tab)
    return { back, crumbs: [{ label: __('Proje') }, { label: __('Projeler'), url: ctx.url('projects.index') }, { label: project.code, url: ctx.url('projects.show', { id: projectId }) }, { label: TABS[tab].label, url: back }] }
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError) return outside
    throw error
  }
}

/** Form ya da düğme projenin sayfasından geldiyse (`back=project`) iş bitince oraya dönülür. */
export const fromProject = (ctx: HttpRequestContext) => str(ctx.body.back) === 'project' || (ctx.body.back === undefined && !!str(ctx.query.projectId))
export const afterSave = (ctx: HttpRequestContext, projectId: string | null, tab: ProjectTab, own: string) => `${projectId && fromProject(ctx) ? tabUrl(ctx, projectId, tab) : own}?saved=1`
