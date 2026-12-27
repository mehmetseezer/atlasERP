/**
 * YALNIZCA GELİŞTİRME: Modül Oluşturucu'nun formundan gelen isteği dosya planına çevirir. Çalışan uygulamaya
 * bağlı değildir; ayrı iş parçacığında çalışır (builder_plan_worker.ts).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  diffLines,
  makeEntityFrom,
  makePageFrom,
  makeProgram,
  makeSettingsFrom,
  makeToursFrom,
  makeTranslationsFrom,
  moduleNew,
  PlanError,
  readDefinition,
  readPageInput,
  readProgram,
  readSettingsDefinition,
  updateEntityFrom,
  updatePageFrom,
  updateSettingsFrom,
  type DiffLine,
  type Plan,
  type PlanAction,
  type PlannedFile,
} from '@atlas/cli'
import type { Location } from './builder_places.ts'

export interface PlanRequest {
  readonly kind: string
  readonly module: string
  readonly update: boolean
  /** Tanımın JSON metni */
  readonly payload: string
  /** Var olan kayıtlara yazılacak değerlerin JSON metni */
  readonly backfill: string
  /** addons kökleri; yeni modül ilkine yazılır */
  readonly locations: readonly Location[]
  /** Değiştirilecek modülün kökü; yeni modülde ve bulunamayan modülde yoktur */
  readonly at: Location | undefined
}

/** Yazılmaya hazır plan */
export interface Planned {
  readonly root: string
  readonly module: string
  readonly digest: string
  readonly files: readonly PlannedFile[]
}

/** Ekrana giden önizleme */
export interface Preview {
  readonly digest: string
  readonly files: ReadonlyArray<{ readonly action: PlanAction; readonly path: string; readonly conflicts: number; readonly lines: readonly DiffLine[] }>
}

export const ICONS = Object.keys(
  JSON.parse(readFileSync(new URL('../../../packages/ui/icons/map.json', import.meta.url), 'utf8')) as Record<string, string>
).sort()

function parsePayload(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  } catch {
    // aşağıdaki hata döner
  }
  throw new PlanError('istek okunamadı')
}

function planOf({ kind, module, update, payload, backfill: fill, locations, at }: PlanRequest): { plan: Plan; module: string } {
  if (kind === 'module') {
    const p = parsePayload(payload)
    const text = (key: string) => (typeof p[key] === 'string' && p[key].trim() ? { [key]: p[key].trim() } : {})
    const id = typeof p.id === 'string' ? p.id.trim() : ''
    if (locations.some((l) => existsSync(join(l.root, l.addons, id || '?')))) throw new PlanError(`"${id}" zaten var.`)
    const order = Number(p.order)
    const plan = moduleNew({
      ...locations[0]!,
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
    if (locations.some((l) => existsSync(join(l.root, l.addons, id || '?')))) throw new PlanError(`"${id}" zaten var.`)
    for (const e of program.entities) assertIcon(e.icon)
    return { plan: makeProgram({ ...locations[0]!, program }), module: id }
  }
  if (!at) throw new PlanError(`"${module}" modülü bulunamadı.`)
  const backfill = Object.fromEntries(
    Object.entries(parsePayload(fill || '{}')).map(([k, v]) => [k, String(v)])
  )
  if (kind === 'entity') {
    const definition = readDefinition(payload)
    assertIcon(definition.icon)
    const target = { ...at, module, definition }
    return { plan: update ? updateEntityFrom({ ...target, backfill }) : makeEntityFrom(target), module }
  }
  if (kind === 'page') {
    const page = readPageInput(payload)
    assertPageIcons(page)
    const target = { ...at, module, page }
    return { plan: update ? updatePageFrom(target) : makePageFrom(target), module }
  }
  if (kind === 'tours') return { plan: makeToursFrom({ ...at, module, tours: parsePayload(payload) }), module }
  if (kind === 'translations') return { plan: makeTranslationsFrom({ ...at, module, translations: parsePayload(payload) }), module }
  if (kind !== 'settings') throw new PlanError('bilinmeyen üretim türü')
  const target = { ...at, module, definition: readSettingsDefinition(payload) }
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

export function planFiles(request: PlanRequest): Planned {
  const { plan, module } = planOf(request)
  const files = plan.preview()
  return { root: plan.root, module, files, digest: createHash('sha256').update(JSON.stringify(files)).digest('hex') }
}

export function previewFiles(request: PlanRequest): Preview {
  const { digest, files } = planFiles(request)
  return {
    digest,
    files: files.map((f) => ({ action: f.action, path: f.path, conflicts: f.conflicts.length, lines: diffLines(f.before, f.after) })),
  }
}
