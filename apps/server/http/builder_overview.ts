/**
 * YALNIZCA GELİŞTİRME: Modül Oluşturucu'nun liste ve yol gösterme sayfaları: başlangıç, hazır programlar, kayıt türleri,
 * süreçler, sayfalar, ilişki haritası, denetim ve rehber. Dosya yazmaz; tanım dosyalarını okur. Kaydetme adımı
 * builder_routes.ts içindedir.
 */
import { __, translateStored } from '@atlas/kernel'
import { join } from 'node:path'
import type { HttpContext } from '@adonisjs/core/http'
import { CHECK_TITLES, describeModule, PROGRAM_TEMPLATES, validateModule, type EntitySummary } from '@atlas/cli'
import { atlasApplication } from './atlas_state.ts'
import { targetNames } from './builder_names.ts'
import { pagesOf } from './builder_pages.ts'
import { changed, HOME, manifestOf, places } from './builder_places.ts'

const summaries = () => places().map(({ id, at }) => ({ ...describeModule(join(at.root, at.addons), id), at, name: manifestOf(at, id).name }))
const entityHref = (e: EntitySummary) => `${HOME}/modules/${e.module}/entities/${e.name}`
/** Çalışan sürecin tanıdığı modülün ekranı açılabilir. */
const isLive = (id: string) => atlasApplication().modules().isAvailable(id) && !changed.has(id)

export function home(ctx: HttpContext) {
  const all = summaries()
  const entities = all.flatMap((m) => m.entities)
  const waiting = all.filter((m) => changed.has(m.id))
  return ctx.view.render('pages/builder/home', {
    counts: { modules: all.length, entities: entities.length, flows: entities.filter((e) => e.states.length).length, pages: all.reduce((n, m) => n + m.pages.length, 0) },
    waiting: waiting.map((m) => ({ name: m.name, href: `${HOME}/modules/${m.id}` })),
    modules: all.map((m) => ({ name: m.name, entities: m.entities.length, href: `${HOME}/modules/${m.id}` })),
    links: { home: HOME },
  })
}

export function programList(ctx: HttpContext) {
  const taken = new Set(places().map((p) => p.id))
  return ctx.view.render('pages/builder/programs', {
    programs: PROGRAM_TEMPLATES.map((t) => ({
      id: t.id,
      name: __(t.name),
      description: __(t.description),
      suits: __(t.suits),
      icon: `${HOME}/icons/${t.iconShape}-${t.iconColor}.svg`,
      entities: t.entities.map((e) => __(e.pluralLabel ?? e.name)),
      used: taken.has(t.id),
      href: `${HOME}/programs/new?from=${t.id}`,
    })),
    links: { home: HOME, blank: `${HOME}/programs/new` },
  })
}

interface IconChoice {
  readonly id: string
  readonly label: string
}
export function programWizard(ctx: HttpContext, icon: { readonly shapes: readonly IconChoice[]; readonly colors: readonly IconChoice[]; readonly suggested: { iconShape: string; iconColor: string } }) {
  const from = String(ctx.request.input('from') ?? '')
  const template = PROGRAM_TEMPLATES.find((t) => t.id === from)
  if (from && !template) return ctx.response.status(404).send(__('Hazır program bulunamadı.'))
  // Aynı program ikinci kez açılırsa kodu boş gelir; ad değiştirilince yeniden kurulur.
  const id = template && !places().some((p) => p.id === template.id) ? template.id : ''
  return ctx.view.render('pages/builder/program', {
    shapes: icon.shapes,
    colors: icon.colors,
    iconBase: `${HOME}/icons`,
    links: { home: HOME, back: `${HOME}/programs` },
    title: template ? __(template.name) : __('Boş program'),
    design: {
      kind: 'program',
      ...(template ? { template: { id, from: template.id, name: template.name, description: template.description, iconShape: template.iconShape, iconColor: template.iconColor, entities: template.entities } } : icon.suggested),
    },
  })
}

export function entityList(ctx: HttpContext) {
  return ctx.view.render('pages/builder/entities', {
    entities: summaries().flatMap((m) => {
      const target = targetNames(m.id)
      return m.entities.map((e) => ({
        label: e.label,
        module: m.name,
        moduleHref: `${HOME}/modules/${m.id}`,
        fields: e.fields,
        links: [...new Set(e.links.map((l) => target(l.target)))],
        states: e.states.length,
        problem: e.problem ?? '',
        href: entityHref(e),
      }))
    }),
    links: { home: HOME, modules: `${HOME}/modules` },
  })
}

export function flowList(ctx: HttpContext) {
  return ctx.view.render('pages/builder/flows', {
    flows: summaries().flatMap((m) =>
      m.entities
        .filter((e) => e.states.length)
        .map((e) => {
          const label = new Map(e.states.map((s) => [s.id, s.label]))
          return {
            label: e.label,
            module: m.name,
            href: `${entityHref(e)}#b-flow`,
            states: e.states,
            steps: e.steps.map((s) => ({ label: s.label, approval: s.approval, from: s.from.map((x) => label.get(x) ?? x).join(', '), to: label.get(s.to) ?? s.to })),
          }
        })
    ),
    links: { home: HOME },
  })
}

export function pageList(ctx: HttpContext) {
  const all = summaries()
  return ctx.view.render('pages/builder/pages', {
    pages: all.flatMap((m) => m.pages.map((p) => ({ title: p.title, module: m.name, href: `${HOME}/modules/${m.id}/pages/${p.id}`, live: isLive(m.id) ? `/${m.id}/pages/${p.id}` : '' }))),
    modules: all.map((m) => ({ value: `${HOME}/modules/${m.id}/pages/new`, label: m.name })),
    links: { home: HOME },
  })
}

export function queryList(ctx: HttpContext) {
  const all = places().map(({ id, at }) => ({ id, name: manifestOf(at, id).name, pages: pagesOf({ ...at, module: id }).filter((p) => p.joins?.length) }))
  return ctx.view.render('pages/builder/queries', {
    queries: all.flatMap((m) => {
      const target = targetNames(m.id)
      return m.pages.map((p) => ({
        title: p.title,
        module: m.name,
        tables: (p.joins ?? []).flatMap((j) => [j.from, ...j.links.map((l) => l.source)]).map(target),
        href: `${HOME}/modules/${m.id}/queries/${p.id}`,
        live: isLive(m.id) ? `/${m.id}/pages/${p.id}` : '',
      }))
    }),
    modules: all.map((m) => ({ value: `${HOME}/modules/${m.id}/queries/new`, label: m.name })),
    links: { home: HOME, create: `${HOME}/new` },
  })
}

// --- İlişki haritası --------------------------------------------------------------------------

const BOX = { width: 190, height: 44, gapX: 90, gapY: 18, pad: 16 }

/** Bağlanılan kayıt solda, bağlanan sağda durur; başka modülün kaydı en soldadır. */
export function layoutMap(entities: readonly EntitySummary[], nameOf: (target: string) => string) {
  const own = new Map(entities.map((e) => [e.name, e]))
  const depth = new Map<string, number>()
  const place = (name: string, path: ReadonlySet<string>): number => {
    const known = depth.get(name)
    if (known !== undefined) return known
    const e = own.get(name)
    if (!e) return 0
    const next = new Set([...path, name])
    // Kendine ve döngüyle bağlı kayıt sütununu ilerletmez.
    const column = 1 + Math.max(0, ...e.links.filter((l) => !next.has(l.target)).map((l) => place(l.target, next)))
    depth.set(name, column)
    return column
  }
  for (const e of entities) place(e.name, new Set())
  const foreign = [...new Set(entities.flatMap((e) => e.links.map((l) => l.target)).filter((t) => !own.has(t)))]
  const start = foreign.length ? 0 : 1
  const rows = new Map<number, number>()
  const put = (column: number) => {
    const row = rows.get(column) ?? 0
    rows.set(column, row + 1)
    return { x: BOX.pad + (column - start) * (BOX.width + BOX.gapX), y: BOX.pad + row * (BOX.height + BOX.gapY) }
  }
  const nodes = [
    ...foreign.map((t) => ({ id: t, label: nameOf(t), href: '', note: __('Başka modül'), ...put(0) })),
    ...entities.map((e) => ({ id: e.name, label: e.label, href: entityHref(e), note: __('{fields} alan{count}', { fields: e.fields, count: e.states.length ? `, ${e.states.length} durum` : '' }), ...put(depth.get(e.name)!) })),
  ]
  const at = new Map(nodes.map((n) => [n.id, n]))
  const edges = entities.flatMap((e) =>
    [...new Map(e.links.filter((l) => l.target !== e.name).map((l) => [l.target, l])).values()].map((l) => {
      const [a, b] = [at.get(l.target)!, at.get(e.name)!]
      const [x1, y1, x2, y2] = [a.x + BOX.width, a.y + BOX.height / 2, b.x, b.y + BOX.height / 2]
      const bend = Math.max(30, (x2 - x1) / 2)
      return { path: `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`, title: `${e.label}: ${l.label}`, required: l.required, from: a.id, to: b.id }
    })
  )
  return {
    nodes,
    edges,
    box: BOX,
    width: Math.max(...nodes.map((n) => n.x + BOX.width), 0) + BOX.pad,
    height: Math.max(...nodes.map((n) => n.y + BOX.height), 0) + BOX.pad,
  }
}

export function relationMap(ctx: HttpContext) {
  const all = summaries().filter((m) => m.entities.length)
  const wanted = String(ctx.request.input('module') ?? '')
  const module = all.find((m) => m.id === wanted) ?? all.find((m) => m.entities.length > 1) ?? all[0]
  return ctx.view.render('pages/builder/map', {
    modules: all.map((m) => ({ value: m.id, label: m.name })),
    module: module ? { id: module.id, name: module.name, href: `${HOME}/modules/${module.id}` } : null,
    map: module ? layoutMap(module.entities, targetNames(module.id)) : null,
    links: { home: HOME, self: `${HOME}/map` },
  })
}

/** Modül denetimi (atlas module:validate); seçilen modülde çalışır. */
export function moduleCheck(ctx: HttpContext) {
  const all = places()
  const wanted = String(ctx.request.input('module') ?? '')
  const chosen = all.find((p) => p.id === wanted)
  const name = (id: string, at = all.find((p) => p.id === id)!.at) => manifestOf(at, id).name
  const report = chosen && validateModule(chosen.id, { root: chosen.at.root, addons: chosen.at.addons })
  return ctx.view.render('pages/builder/check', {
    modules: all.map((p) => ({ value: p.id, label: name(p.id, p.at) })),
    module: chosen ? { id: chosen.id, name: name(chosen.id, chosen.at), href: `${HOME}/modules/${chosen.id}` } : null,
    report: report ? { errors: report.errors, warnings: report.warnings, checks: report.checks.map((c) => ({ title: __(CHECK_TITLES[c.id]), findings: c.findings.map((f) => ({ ...f, message: translateStored(f.message) })) })) } : null,
    links: { home: HOME, self: `${HOME}/check` },
  })
}

export const guide = (ctx: HttpContext) =>
  ctx.view.render('pages/builder/guide', { links: { home: HOME, programs: `${HOME}/programs`, modules: `${HOME}/modules` } })
