/**
 * Program: bir modül ve birbirine bağlı kayıt türleri tek planda (ADR-0059). Kayıt türü üretimi, modülün diskteki
 * dosyalarını okuyarak ilerler; program bu yüzden önce geçici bir kökte adım adım üretilir, sonuç gerçek köke tek
 * bir plan olarak döner. Geçici kökte öbür modüller bağlantıdır (junction), kopyalanmaz.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkDefinition, readDefinition, type EntityDefinition } from './definition.ts'
import { makeEntityFrom } from './generators/entity.ts'
import { moduleNew } from './generators/module.ts'
import { makePageFrom } from './generators/page.ts'
import type { PageBlockInput, PageInput } from './pages.ts'
import { Plan, PlanError } from './plan.ts'

export interface ProgramInput {
  readonly module: { readonly id: string; readonly name?: string; readonly description?: string; readonly iconShape?: string; readonly iconColor?: string; readonly order?: number }
  readonly entities: readonly EntityDefinition[]
  /** Kayıtları özetleyen "Genel bakış" sayfası */
  readonly overview?: boolean
}

const MAX_ENTITIES = 20

/** Bağlanılan kayıt önce üretilir; kendine bağlantı sırayı etkilemez. */
export function inOrder(entities: readonly EntityDefinition[]): EntityDefinition[] {
  const byName = new Map(entities.map((e) => [e.name, e]))
  if (byName.size !== entities.length) {
    const twice = entities.find((e, i) => entities.findIndex((x) => x.name === e.name) !== i)!
    throw new PlanError(`"${twice.label ?? twice.name}": aynı adda iki kayıt türü var`)
  }
  const out: EntityDefinition[] = []
  const state = new Map<string, 'open' | 'done'>()
  const visit = (e: EntityDefinition, path: readonly string[]) => {
    if (state.get(e.name) === 'done') return
    if (state.get(e.name) === 'open') throw new PlanError(`kayıt türleri birbirine döngüyle bağlı: ${[...path, e.name].join(' → ')}`)
    state.set(e.name, 'open')
    for (const f of [...e.fields, ...(e.lines?.fields ?? [])]) {
      const target = f.type === 'relation' && f.target !== e.name ? byName.get(f.target ?? '') : undefined
      if (target) visit(target, [...path, e.name])
    }
    state.set(e.name, 'done')
    out.push(e)
  }
  for (const e of entities) visit(e, [])
  return out
}

/** Kayıt sayıları, durum dağılımı ve son kayıtlardan oluşan giriş sayfası; sonra tasarım ekranında değiştirilir. */
export function overviewPage(entities: readonly EntityDefinition[]): PageInput {
  const colors = ['blue', 'emerald', 'amber', 'rose'] as const
  const staged = entities.filter((e) => e.states?.length)
  const latest = [...(staged.length ? staged : entities)].reverse().slice(0, 2)
  const nameOf = (e: EntityDefinition) => e.pluralLabel ?? e.label ?? e.name
  const cards = entities.slice(-4).map((e, i): PageBlockInput => {
    const first = e.states?.[0]
    return {
      type: 'stat-card',
      source: e.name,
      title: first ? `${nameOf(e)}: ${first.label ?? first.id}` : nameOf(e),
      ...(first ? { where: [{ field: 'status', is: 'in', values: [first.id] }] } : {}),
      icon: e.icon ?? 'ti ti-list',
      color: colors[i % colors.length]!,
    }
  })
  const charts = staged.slice(-2).map((e): PageBlockInput => ({ type: 'chart', source: e.name, title: `Duruma göre ${nameOf(e).toLocaleLowerCase('tr-TR')}`, group: 'status' }))
  const tables = latest.map((e): PageBlockInput => {
    const { fields } = checkDefinition(e)
    const columns = fields.filter((f) => !f.permission && !['textarea', 'secret'].includes(f.type)).slice(0, 4).map((f) => f.name)
    return { type: 'data-table', source: e.name, title: `Son ${nameOf(e).toLocaleLowerCase('tr-TR')}`, columns: [...columns, ...(e.states?.length ? ['status'] : [])], limit: 8 }
  })
  const row = (blocks: PageBlockInput[]): PageBlockInput[] => (blocks.length ? [{ type: 'section', columns: Math.max(1, blocks.length) as 1 | 2 | 3 | 4, blocks }] : [])
  return { version: 1, id: 'genel-bakis', title: 'Genel bakış', icon: 'ti ti-layout-dashboard', blocks: [...row(cards), ...row(charts), ...row(tables)] }
}

/** Programı üretir; dosyalar gerçek kökte henüz yoktur. */
export function makeProgram(o: { readonly root: string; readonly addons?: string; readonly program: ProgramInput }): Plan {
  const { module, entities, overview } = o.program
  const addons = o.addons ?? 'addons'
  if (!entities.length) throw new PlanError('programda en az bir kayıt türü olmalı')
  if (entities.length > MAX_ENTITIES) throw new PlanError(`programda en çok ${MAX_ENTITIES} kayıt türü olabilir`)
  const ordered = inOrder(entities)
  // Kimlik denetlenmeden yol kurulmaz; sunucu paketine eklenen bağımlılık da bu plandan gelir.
  const base = moduleNew({ root: o.root, addons, ...module })
  const stage = mkdtempSync(join(tmpdir(), 'atlas-program-'))
  try {
    mkdirSync(join(stage, addons), { recursive: true })
    for (const id of readdirSync(join(o.root, addons)))
      if (existsSync(join(o.root, addons, id, 'module.json'))) symlinkSync(join(o.root, addons, id), join(stage, addons, id), 'junction')
    const at = { root: stage, addons }
    moduleNew({ ...at, ...module }).apply()
    for (const definition of ordered) {
      try {
        makeEntityFrom({ ...at, module: module.id, definition }).apply()
      } catch (error) {
        // Birden çok kayıt türü birlikte denetlenir: hatanın hangisinde olduğu söylenir.
        if (error instanceof Error) error.message = `${definition.label ?? definition.name}: ${error.message}`
        throw error
      }
    }
    if (overview) makePageFrom({ ...at, module: module.id, page: overviewPage(ordered) }).apply()
    const plan = new Plan(o.root)
    const prefix = `${addons}/${module.id}/`
    for (const f of base.preview()) if (!f.path.startsWith(prefix)) plan.edit(join(o.root, f.path), () => f.after)
    for (const path of readdirSync(join(stage, addons, module.id), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort())
      plan.create(join(o.root, path.slice(stage.length + 1)), readFileSync(path, 'utf8'))
    return plan
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

/** Tarayıcıdan ya da dosyadan gelen program; kayıt türleri tanım dosyasıyla aynı biçim denetiminden geçer. */
export function readProgram(value: unknown): ProgramInput {
  const p = value as { module?: Record<string, unknown>; entities?: unknown; overview?: unknown } | null
  if (!p || typeof p !== 'object' || !p.module || typeof p.module !== 'object' || !Array.isArray(p.entities)) throw new PlanError('program: "module" ve "entities" gerekli')
  const text = (key: string) => (typeof p.module![key] === 'string' && (p.module![key] as string).trim() ? { [key]: (p.module![key] as string).trim() } : {})
  const order = Number(p.module.order)
  return {
    module: { id: '', ...text('id'), ...text('name'), ...text('description'), ...text('iconShape'), ...text('iconColor'), ...(Number.isInteger(order) && order > 0 ? { order } : {}) },
    entities: p.entities.map((e) => readDefinition(JSON.stringify(e))),
    overview: p.overview === true,
  }
}
