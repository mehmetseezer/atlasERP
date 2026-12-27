/** YALNIZCA GELİŞTİRME: Modül Oluşturucu'nun tanıtım turu ekranı (ADR-0062). Yazma builder_routes.ts'teki ortak önizleme yolundan geçer. */
import { __ } from '@atlas/kernel'
import { join } from 'node:path'
import type { HttpContext } from '@adonisjs/core/http'
import { RuntimeTokens, type RegisteredNavigation, type RegisteredRoute } from '@atlas/core-runtime'
import { MAX_TOUR_STEPS, TOUR_PARTS } from '@atlas/sdk'
import { toursOf } from '@atlas/cli'
import { atlasApplication } from './atlas_state.ts'
import { changed, definitionsOf, HOME, locate, manifestOf } from './builder_places.ts'
import { kindOf } from './tours.ts'

const leaves = (items: readonly RegisteredNavigation[]): RegisteredNavigation[] => items.flatMap((i) => (i.children.length ? leaves(i.children) : [i]))
const baseOf = (route: RegisteredRoute) => route.definition.name.split('.').slice(0, -1).join('.')

/** Turu yazılabilen sayfalar: menüdekiler sırasıyla, ardından aynı kaydın formu ve sayfası */
function pagesOf(module: string) {
  const presentation = atlasApplication().container.resolve(RuntimeTokens.Presentation)
  const routes = presentation.routes().filter((r) => r.owner === module && r.method === 'GET')
  const menu = leaves(presentation.navigation().filter((n) => n.owner === module))
  const found = new Map<string, { name: string; label: string; href: string | null }>()
  const add = (route: RegisteredRoute, label: string) => {
    const { name } = route.definition
    if (!found.has(name)) found.set(name, { name, label, href: route.path.includes(':') ? null : route.path })
  }
  for (const item of menu) {
    add(item.route, item.label)
    const base = baseOf(item.route)
    if (!item.route.definition.name.endsWith('.index')) continue
    for (const route of routes) {
      if (baseOf(route) !== base) continue
      const kind = kindOf(route)
      if (kind === 'new') add(route, __('{label}: yeni kayıt formu', { label: item.label }))
      if (kind === 'record') add(route, __('{label}: kayıt sayfası', { label: item.label }))
    }
  }
  return [...found.values()]
}

export function tourEditor(ctx: HttpContext) {
  const id = String(ctx.params.module)
  const l = locate(id)
  if (!l) return ctx.response.status(404).send(__('Modül bulunamadı.'))
  const fields = Object.fromEntries(
    definitionsOf(l, id).map((d) => [d.plural ?? d.name, d.fields.map((f) => ({ value: `field:${f.name}`, label: f.label ?? f.name }))])
  )
  return ctx.view.render('pages/builder/tours', {
    manifest: manifestOf(l, id),
    restart: changed.has(id),
    links: { home: HOME, back: `${HOME}/modules/${id}` },
    design: {
      module: id,
      tours: toursOf(join(l.root, l.addons, id)),
      pages: pagesOf(id),
      parts: Object.entries(TOUR_PARTS).map(([value, label]) => ({ value, label })),
      fields,
      maxSteps: MAX_TOUR_STEPS,
    },
  })
}
