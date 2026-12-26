/**
 * YALNIZCA GELİŞTİRME (ATLAS_MODULE_BUILDER=true, NODE_ENV≠production): Modül Oluşturucu ekranları
 * (Modül Kitapçığı 02 · Module builder). Üretim @atlas/cli planlarıyla yapılır; komut satırı ile aynı
 * tanım ve denetimler geçerlidir. Çıktı depoya commit edilen kaynak koddur.
 *
 * Yazma iki adımdır: önizleme değişecek dosyaları ve özetini (digest) döner; kaydetme planı yeniden
 * kurar ve özet aynıysa yazar. Arada dosya değiştiyse yazmaz.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import {
  contractChoices,
  diffLines,
  FIELD_TYPES,
  FieldSpecError,
  ICON_COLORS,
  ICON_SHAPES,
  isIconColor,
  isIconShape,
  makeEntityFrom,
  makePageFrom,
  makeProgram,
  makeSettingsFrom,
  makeToursFrom,
  NOT_IN_LINES,
  moduleIcon,
  moduleLayout,
  moduleNew,
  PlanError,
  readDefinition,
  readPageInput,
  readProgram,
  readSettingsDefinition,
  relationChoices,
  SETTINGS_FILE,
  teamChoices,
  updateEntityFrom,
  updatePageFrom,
  updateSettingsFrom,
  type EntityDefinition,
  type Plan,
  type PlannedFile,
} from '@atlas/cli'
import { SecurityTokens } from '@atlas/core-security'
import { isAtlasError } from '@atlas/kernel'
import { REPO_ROOT } from '../start/kernel.ts'
import { atlasApplication } from './atlas_state.ts'
import { designState, drawCanvas, forgetSources, pagesOf, queryState } from './builder_pages.ts'
import { entityList, flowList, guide, home, moduleCheck, pageList, programList, programWizard, queryList, relationMap } from './builder_overview.ts'
import { tourEditor } from './builder_tours.ts'
import { contractNames, relationNames } from './builder_names.ts'
import { changed, definitionsOf, HOME, locate, locations, manifestOf, places, type Location } from './builder_places.ts'
import { BUILDER_PERMISSION } from './shell.ts'

const ENTITY = /^[a-z][a-z0-9-]*$/

const ICONS = Object.keys(
  JSON.parse(readFileSync(join(REPO_ROOT, 'packages/ui/icons/map.json'), 'utf8')) as Record<string, string>
).sort()

const TYPE_LABELS: Record<(typeof FIELD_TYPES)[number], string> = {
  text: 'Metin',
  code: 'Kod (benzersiz)',
  textarea: 'Uzun metin',
  int: 'Tam sayı',
  decimal: 'Ondalık sayı',
  money: 'Tutar',
  date: 'Tarih',
  bool: 'Evet / hayır',
  select: 'Seçim listesi',
  relation: 'Kayıt bağlantısı',
  number: 'Belge numarası',
  secret: 'Gizli (şifreli)',
}
const NOT_IN_SETTINGS = ['code', 'relation', 'number', 'secret']
const typeChoices = (without: readonly string[]) =>
  FIELD_TYPES.filter((t) => !without.includes(t)).map((value) => ({ value, label: TYPE_LABELS[value] }))

/** Builder'ın bu modüle ekleme yapabilmesi için gereken düzen; değilse nedeni. */
function unsupported(l: Location, id: string): string | undefined {
  try {
    const dir = join(l.root, l.addons, id)
    moduleLayout(dir, `${l.addons}/${id}`)
    const workspace = join(dir, 'presentation/http/controllers/workspace.controller.ts')
    return existsSync(workspace) && readFileSync(workspace, 'utf8').includes('atlas:tiles')
      ? undefined
      : 'Bu modülde oluşturucunun ekleme noktaları (// atlas: işaretçileri) yok; kayıt türü eklenemez.'
  } catch (error) {
    if (error instanceof PlanError) return error.message
    throw error
  }
}

const isInputError = (error: unknown): error is Error => error instanceof PlanError || error instanceof FieldSpecError

/** Oturum ve izin; eksikse yanıtı kurar ve false döner. */
async function allowed(ctx: HttpContext): Promise<boolean> {
  const principal = ctx.atlas?.principal
  if (!principal || principal.kind !== 'user') {
    ctx.response.redirect().toPath('/')
    return false
  }
  const identity = atlasApplication().container.resolve(SecurityTokens.IdentityBridge)
  if (await identity.can(principal, BUILDER_PERMISSION, ctx.atlas.companyId)) return true
  ctx.response.status(403).send('Modül Oluşturucu için sistem ayarları izni gerekir.')
  return false
}

type Handler = (ctx: HttpContext) => unknown
const guarded = (handler: Handler) => async (ctx: HttpContext) => ((await allowed(ctx)) ? handler(ctx) : undefined)

const notFound = (ctx: HttpContext, message: string) => ctx.response.status(404).send(message)

// --- Ekranlar ---------------------------------------------------------------------------------

function moduleList(ctx: HttpContext) {
  const status = new Map(
    atlasApplication()
      .modules()
      .status()
      .map((s) => [s.id, s.state as string])
  )
  const modules = places().map(({ id, at }) => {
    const m = manifestOf(at, id)
    return {
      id,
      name: m.name,
      version: m.version,
      tables: m.data.tables.length,
      entities: definitionsOf(at, id).length,
      supported: !unsupported(at, id),
      state: changed.has(id) ? 'changed' : (status.get(id) ?? 'NEW'),
      href: `${HOME}/modules/${id}`,
    }
  })
  return ctx.view.render('pages/builder/index', { modules, links: { home: HOME, create: `${HOME}/new`, programs: `${HOME}/programs` } })
}

const newModule = (ctx: HttpContext) =>
  ctx.view.render('pages/builder/module_form', {
    shapes: choices(ICON_SHAPES),
    colors: choices(ICON_COLORS),
    iconBase: `${HOME}/icons`,
    links: { home: HOME, back: `${HOME}/modules` },
    design: { kind: 'module', ...suggestedIcon() },
  })

const choices = (set: Record<string, { label: string }>) => Object.entries(set).map(([id, { label }]) => ({ id, label }))

/** Yeni modül formu her modülde sıradaki biçim ve renkle açılır; art arda açılan modüller birbirine benzemez. */
function suggestedIcon(): { iconShape: string; iconColor: string } {
  const count = locations().reduce((n, l) => n + readdirSync(join(l.root, l.addons)).length, 0)
  const at = (set: object) => Object.keys(set)[count % Object.keys(set).length]!
  return { iconShape: at(ICON_SHAPES), iconColor: at(ICON_COLORS) }
}

/** İkon önizlemesi: /_dev/builder/icons/<biçim>-<renk>.svg */
function iconPreview(ctx: HttpContext) {
  const [, shape = '', color = ''] = /^([a-z]+)-([a-z]+)\.svg$/.exec(String(ctx.params.file)) ?? []
  if (!isIconShape(shape) || !isIconColor(color)) return ctx.response.status(404).send('')
  ctx.response.header('Content-Type', 'image/svg+xml')
  ctx.response.header('Cache-Control', 'private, max-age=3600')
  return ctx.response.send(moduleIcon(shape, color))
}

async function modulePage(ctx: HttpContext, error?: string) {
  const id = String(ctx.params.module)
  const l = locate(id)
  if (!l) return notFound(ctx, 'Modül bulunamadı.')
  const app = atlasApplication()
  const manifest = manifestOf(l, id)
  const definitions = definitionsOf(l, id)
  const settings = existsSync(join(l.root, l.addons, id, SETTINGS_FILE))
  const settingsTable = `${manifest.data.tablePrefix}settings`
  const tableOf = (d: EntityDefinition) => `${manifest.data.tablePrefix}${(d.plural ?? d.name).replace(/-/g, '_')}`
  const lineTableOf = (d: EntityDefinition) => `${manifest.data.tablePrefix}${d.name.replace(/-/g, '_')}_lines`
  const generated = new Set([
    ...definitions.flatMap((d) => [tableOf(d), ...(d.lines ? [lineTableOf(d)] : [])]),
    ...(settings ? [settingsTable] : []),
  ])
  const live = app.modules().isAvailable(id)
  const database = await app
    .modules()
    .databaseState(id)
    .catch((e: Error) => ({ installState: 'NOT_INSTALLED' as const, pending: [], problem: e.message }))
  const base = `${HOME}/modules/${id}`
  if (error) ctx.response.status(422)
  return ctx.view.render('pages/builder/module', {
    id,
    manifest,
    error: error ?? null,
    saved: ctx.request.input('saved') === '1',
    unsupported: unsupported(l, id) ?? null,
    entities: definitions.map((d) => ({
      name: d.name,
      label: d.label ?? d.name,
      table: tableOf(d),
      fields: d.fields.length,
      lines: d.lines?.fields.length ?? 0,
      states: d.states?.length ?? 0,
      seeds: d.seeds?.length ?? 0,
      href: `${base}/entities/${d.name}`,
      copy: `${base}/entities/new?from=${d.name}`,
      live: live && !changed.has(id) ? `/${id}/${d.plural}` : null,
    })),
    pages: pagesOf({ ...l, module: id }).map((p) => ({
      title: p.title,
      href: `${base}/pages/${p.id}`,
      live: live && !changed.has(id) ? `/${id}/pages/${p.id}` : null,
    })),
    handwritten: manifest.data.tables.map((t) => t.name).filter((t) => !generated.has(t)),
    settings: { generated: settings, handwritten: !settings && manifest.data.tables.some((t) => t.name === settingsTable) },
    database: {
      state: database.installState,
      pending: database.pending,
      problem: 'problem' in database ? database.problem : null,
    },
    restart: changed.has(id),
    links: { home: HOME, back: `${HOME}/modules`, entity: `${base}/entities/new`, page: `${base}/pages/new`, settings: `${base}/settings`, tours: `${base}/tours`, database: `${base}/database` },
  })
}

function editor(ctx: HttpContext, kind: 'entity' | 'settings') {
  const id = String(ctx.params.module)
  const l = locate(id)
  if (!l) return notFound(ctx, 'Modül bulunamadı.')
  const name = kind === 'entity' ? (ctx.params.name as string | undefined) : undefined
  const path = join(l.root, l.addons, id, kind === 'entity' ? `builder/${name}.json` : SETTINGS_FILE)
  if (name !== undefined && (!ENTITY.test(name) || !existsSync(path)))
    return notFound(ctx, 'Kayıt türünün tanım dosyası yok.')
  const text = (kind === 'settings' || name !== undefined) && existsSync(path) ? readFileSync(path, 'utf8') : undefined
  // Yeni kayıt türü var olan bir tasarımdan başlayabilir; hiçbir parçası kayıtlı sayılmaz.
  const from = kind === 'entity' && name === undefined ? String(ctx.request.input('from') ?? '') : ''
  const source = from && definitionsOf(l, id).find((d) => d.name === from)
  if (from && !source) return notFound(ctx, 'Kopyalanacak kayıt türünün tanım dosyası yok.')
  const definition =
    text === undefined ? null : kind === 'entity' ? readDefinition(text) : readSettingsDefinition(text)
  const manifest = manifestOf(l, id)
  return ctx.view.render('pages/builder/editor', {
    kind,
    manifest,
    icons: ICONS,
    links: { back: `${HOME}/modules/${id}`, home: HOME },
    design: {
      kind,
      module: id,
      mode: definition ? 'update' : 'create',
      definition: definition ?? (source || null),
      copied: Boolean(source),
      types: typeChoices(kind === 'entity' ? [] : NOT_IN_SETTINGS),
      lineTypes: kind === 'entity' ? typeChoices(NOT_IN_LINES) : [],
      relations: kind === 'entity' ? relationNames(relationChoices({ ...l, module: id }), id) : [],
      ...(kind === 'entity' ? { contracts: contractNames(contractChoices({ ...l, module: id })), entities: teamChoices(definitionsOf(l, id)) } : {}),
    },
  })
}

function queryDesigner(ctx: HttpContext) {
  const id = String(ctx.params.module)
  const l = locate(id)
  if (!l) return notFound(ctx, 'Modül bulunamadı.')
  const name = ctx.params.name as string | undefined
  const design = name === undefined || ENTITY.test(name) ? queryState({ ...l, module: id }, name) : undefined
  if (!design || (name !== undefined && !design.page?.joins?.length)) return notFound(ctx, 'Sorgunun tanım dosyası yok.')
  const base = `${HOME}/modules/${id}`
  return ctx.view.render('pages/builder/query', {
    manifest: manifestOf(l, id),
    icons: ICONS,
    links: { back: `${HOME}/queries`, home: HOME, canvas: `${base}/canvas`, page: name ? `${base}/pages/${name}` : '' },
    design,
  })
}

function designer(ctx: HttpContext) {
  const id = String(ctx.params.module)
  const l = locate(id)
  if (!l) return notFound(ctx, 'Modül bulunamadı.')
  const name = ctx.params.name as string | undefined
  const design = name === undefined || ENTITY.test(name) ? designState({ ...l, module: id }, name) : undefined
  if (!design || (name !== undefined && !design.page)) return notFound(ctx, 'Sayfanın tanım dosyası yok.')
  const base = `${HOME}/modules/${id}`
  return ctx.view.render('pages/builder/page', {
    manifest: manifestOf(l, id),
    icons: ICONS,
    links: { back: base, home: HOME, canvas: `${base}/canvas` },
    design,
  })
}

function canvas(ctx: HttpContext) {
  const id = String(ctx.params.module)
  const l = locate(id)
  return l ? drawCanvas(ctx, { ...l, module: id }) : notFound(ctx, 'Modül bulunamadı.')
}

// --- Önizleme ve yazma ------------------------------------------------------------------------

function parsePayload(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  } catch {
    // aşağıdaki hata döner
  }
  throw new PlanError('istek okunamadı')
}

function planOf(ctx: HttpContext): { plan: Plan; module: string } {
  const input = (name: string) => String(ctx.request.input(name) ?? '')
  const kind = input('kind')
  const payload = input('payload')
  if (kind === 'module') {
    const p = parsePayload(payload)
    const text = (key: string) => (typeof p[key] === 'string' && p[key].trim() ? { [key]: p[key].trim() } : {})
    const id = typeof p.id === 'string' ? p.id.trim() : ''
    if (locations().some((l) => existsSync(join(l.root, l.addons, id || '?')))) throw new PlanError(`"${id}" zaten var.`)
    const order = Number(p.order)
    const plan = moduleNew({
      ...locations()[0]!,
      id,
      ...text('name'),
      ...text('description'),
      ...text('iconShape'),
      ...text('iconColor'),
      ...(Number.isInteger(order) && order > 0 ? { order } : {}),
    })
    return { plan, module: id }
  }
  if (kind === 'program') {
    const program = readProgram(parsePayload(payload))
    const { id } = program.module
    if (locations().some((l) => existsSync(join(l.root, l.addons, id || '?')))) throw new PlanError(`"${id}" zaten var.`)
    for (const e of program.entities) assertIcon(e.icon)
    return { plan: makeProgram({ ...locations()[0]!, program }), module: id }
  }
  const module = input('module')
  const l = locate(module)
  if (!l) throw new PlanError(`"${module}" modülü bulunamadı.`)
  const update = input('mode') === 'update'
  const backfill = Object.fromEntries(
    Object.entries(parsePayload(input('backfill') || '{}')).map(([k, v]) => [k, String(v)])
  )
  if (kind === 'entity') {
    const definition = readDefinition(payload)
    assertIcon(definition.icon)
    const target = { ...l, module, definition }
    return { plan: update ? updateEntityFrom({ ...target, backfill }) : makeEntityFrom(target), module }
  }
  if (kind === 'page') {
    const page = readPageInput(payload)
    assertPageIcons(page)
    const target = { ...l, module, page }
    return { plan: update ? updatePageFrom(target) : makePageFrom(target), module }
  }
  if (kind === 'tours') return { plan: makeToursFrom({ ...l, module, tours: parsePayload(payload) }), module }
  if (kind !== 'settings') throw new PlanError('bilinmeyen üretim türü')
  const target = { ...l, module, definition: readSettingsDefinition(payload) }
  return { plan: update ? updateSettingsFrom({ ...target, backfill }) : makeSettingsFrom(target), module }
}

/** Setten olmayan simge ekranda boş görünür ve ikon testini düşürür. */
function assertIcon(icon: unknown): void {
  if (typeof icon === 'string' && icon && !ICONS.includes(icon.replace(/^ti ti-/, '')))
    throw new PlanError(`"${icon}" simge setinde yok; listeden seçin`)
}

/** Sayfanın ve bloklarının simgeleri */
const assertPageIcons = (page: unknown): void => {
  JSON.stringify(page, (name, value: unknown) => {
    if (/icon$/i.test(name)) assertIcon(value)
    return value
  })
}

/** Yeni modülün paketi `npm install` beklenmeden bağlanır; yoksa onun kaydını okuyan başka modül açılışta yüklenemez. */
function linkPackage(id: string): void {
  const l = locate(id)
  const scope = l && join(l.root, 'node_modules/@atlas')
  if (!scope || !existsSync(scope) || existsSync(join(scope, `addon-${id}`))) return
  symlinkSync(join('../..', l.addons, id), join(scope, `addon-${id}`), 'junction')
}

const digestOf = (files: readonly PlannedFile[]) =>
  createHash('sha256').update(JSON.stringify(files)).digest('hex')

function preview(ctx: HttpContext) {
  try {
    const files = planOf(ctx).plan.preview()
    return ctx.response.json({
      digest: digestOf(files),
      files: files.map((f) => ({
        action: f.action,
        path: f.path,
        conflicts: f.conflicts.length,
        lines: diffLines(f.before, f.after),
      })),
    })
  } catch (error) {
    if (!isInputError(error)) throw error
    return ctx.response.status(422).json({ error: { message: error.message } })
  }
}

async function apply(ctx: HttpContext) {
  try {
    const { plan, module } = planOf(ctx)
    const files = plan.preview()
    if (digestOf(files) !== ctx.request.input('digest'))
      return ctx.response
        .status(409)
        .json({ error: { message: 'Dosyalar önizlemeden sonra değişti; yeniden önizleyin.' } })
    plan.apply({ allowConflicts: ctx.request.input('allowConflicts') === '1' })
    linkPackage(module)
    changed.add(module)
    forgetSources()
    await atlasApplication()
      .container.resolve(SecurityTokens.Audit)
      .record({
        action: 'builder.apply',
        outcome: 'success',
        // Öğe betiği sayfayı açan herkesin oturumunda çalışır; yazıldığı kayıtta görünür.
        reason: `${files.length} dosya${files.some((f) => /resources\/pages\/[^/]+\.js$/.test(f.path)) ? ', sayfa betiği değişti' : ''}`,
        resourceType: 'module',
        resourceId: module,
      })
    return ctx.response.json({ redirect: `${HOME}/modules/${module}?saved=1` })
  } catch (error) {
    if (!isInputError(error)) throw error
    return ctx.response.status(422).json({ error: { message: error.message } })
  }
}

/** Kurar ve etkinleştirir ya da bekleyen migration'ı uygular (console.ts modules:install / upgrade ile aynı). */
async function database(ctx: HttpContext) {
  const id = String(ctx.params.module)
  if (!locate(id)) return notFound(ctx, 'Modül bulunamadı.')
  const modules = atlasApplication().modules()
  try {
    const { installState } = await modules.databaseState(id)
    if (installState === 'NOT_INSTALLED' || installState === 'UNINSTALLED') await modules.install(id)
    else await modules.upgrade(id)
    if (installState !== 'ENABLED') await modules.enable(id)
    changed.add(id)
  } catch (error) {
    if (!isAtlasError(error)) throw error
    return modulePage(ctx, error.message)
  }
  return ctx.response.redirect().status(303).toPath(`${HOME}/modules/${id}`)
}

const newProgram = (ctx: HttpContext) =>
  programWizard(ctx, { shapes: choices(ICON_SHAPES), colors: choices(ICON_COLORS), suggested: suggestedIcon() })

export function registerBuilderRoutes(): void {
  router.get(HOME, guarded(home)).as('dev.builder')
  router.get(`${HOME}/programs`, guarded(programList)).as('dev.builder.programs')
  router.get(`${HOME}/programs/new`, guarded(newProgram)).as('dev.builder.program.new')
  router.get(`${HOME}/entities`, guarded(entityList)).as('dev.builder.entities')
  router.get(`${HOME}/flows`, guarded(flowList)).as('dev.builder.flows')
  router.get(`${HOME}/pages`, guarded(pageList)).as('dev.builder.pages')
  router.get(`${HOME}/queries`, guarded(queryList)).as('dev.builder.queries')
  router.get(`${HOME}/map`, guarded(relationMap)).as('dev.builder.map')
  router.get(`${HOME}/check`, guarded(moduleCheck)).as('dev.builder.check')
  router.get(`${HOME}/guide`, guarded(guide)).as('dev.builder.guide')
  router.get(`${HOME}/modules`, guarded(moduleList)).as('dev.builder.modules')
  router.get(`${HOME}/new`, guarded(newModule)).as('dev.builder.new')
  router.get(`${HOME}/icons/:file`, guarded(iconPreview)).as('dev.builder.icon')
  router.post(`${HOME}/preview`, guarded(preview)).as('dev.builder.preview')
  router.post(`${HOME}/apply`, guarded(apply)).as('dev.builder.apply')
  router.get(`${HOME}/modules/:module`, guarded((ctx) => modulePage(ctx))).as('dev.builder.module')
  router.get(`${HOME}/modules/:module/settings`, guarded((ctx) => editor(ctx, 'settings'))).as('dev.builder.settings')
  router.get(`${HOME}/modules/:module/tours`, guarded(tourEditor)).as('dev.builder.tours')
  router
    .get(`${HOME}/modules/:module/entities/new`, guarded((ctx) => editor(ctx, 'entity')))
    .as('dev.builder.entity.new')
  router.get(`${HOME}/modules/:module/entities/:name`, guarded((ctx) => editor(ctx, 'entity'))).as('dev.builder.entity')
  router.get(`${HOME}/modules/:module/pages/new`, guarded(designer)).as('dev.builder.page.new')
  router.get(`${HOME}/modules/:module/pages/:name`, guarded(designer)).as('dev.builder.page')
  router.get(`${HOME}/modules/:module/queries/new`, guarded(queryDesigner)).as('dev.builder.query.new')
  router.get(`${HOME}/modules/:module/queries/:name`, guarded(queryDesigner)).as('dev.builder.query')
  router.post(`${HOME}/modules/:module/canvas`, guarded(canvas)).as('dev.builder.canvas')
  router.post(`${HOME}/modules/:module/database`, guarded(database)).as('dev.builder.database')
}
