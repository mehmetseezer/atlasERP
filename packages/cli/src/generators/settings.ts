/**
 * atlas make:settings <modül> --fields ...: şirket bazında tek kayıtlık modül ayarları (Modül
 * Kitapçığı modül bölümleri, "Ayarlar"). Kaydedilmemiş ayar varsayılan değerleriyle okunur.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as tpl from '../../templates/settings/index.ts'
import {
  definitionText,
  DEFINITION_VERSION,
  fieldInput,
  readSettingsDefinition,
  SETTINGS_FILE,
  type SettingsDefinition,
} from '../definition.ts'
import { addedFields, alterColumns, type Backfill } from '../evolve.ts'
import { buildFields, rejectRecordOnly, checkLabel, parseFields } from '../fields.ts'
import { replaceBlock } from '../merge.ts'
import { pascal, q } from '../naming.ts'
import { insertAt, Plan, PlanError } from '../plan.ts'
import { addTable, moduleLayout, nextMigration } from './entity.ts'

export interface SettingsOptions {
  readonly root: string
  readonly module: string
  readonly fields: string
  readonly label?: string
  readonly addons?: string
}

interface Manifest {
  id: string
  name: string
  data: { tablePrefix: string; tables: Array<{ name: string; scope: string }> }
  permissions: string[]
}

/** Komut satırı bayraklarından üretir. */
export function makeSettings(o: SettingsOptions): Plan {
  return makeSettingsFrom({
    root: o.root,
    module: o.module,
    ...(o.addons ? { addons: o.addons } : {}),
    definition: {
      version: DEFINITION_VERSION,
      ...(o.label?.trim() ? { label: o.label.trim() } : {}),
      fields: parseFields(o.fields, { record: true }).map(fieldInput),
    },
  })
}

interface Target {
  readonly root: string
  readonly module: string
  readonly addons?: string
  readonly definition: SettingsDefinition
}

function describe(o: Target) {
  const label = `${o.addons ?? 'addons'}/${o.module}`
  const dir = join(o.root, label)
  const manifestPath = join(dir, 'module.json')
  if (!existsSync(manifestPath)) throw new PlanError(`${label}/module.json bulunamadı.`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
  checkLabel('ayarlar', o.definition.label)
  const fields = buildFields(o.definition.fields, { record: true })
  rejectRecordOnly(fields)
  for (const f of fields) {
    if (f.type === 'code' || f.type === 'relation' || f.type === 'number' || f.type === 'secret')
      throw new PlanError(`"${f.name}": ayarlarda ${f.type} türü kullanılamaz`)
    if (f.default === 'today') throw new PlanError(`"${f.name}": ayarlarda sabit bir tarih verin`)
    if (f.required && f.type !== 'bool' && !f.default)
      throw new PlanError(`"${f.name}": zorunlu ayarın varsayılanı olmalı (örnek: ${f.name}:${f.type}!~değer)`)
  }
  const c: tpl.SettingsContext = {
    module: { id: manifest.id, name: manifest.name },
    pascal: `${pascal(manifest.id)}Settings`,
    label: o.definition.label?.trim() || `${manifest.name} ayarları`,
    table: `${manifest.data.tablePrefix}settings`,
    permission: `${manifest.id}.settings.manage`,
    fields,
  }
  const files = new Map([
    [
      SETTINGS_FILE,
      definitionText({ version: DEFINITION_VERSION, label: c.label, fields: fields.map(fieldInput) }),
    ],
    ['contracts/settings.ts', tpl.contracts(c)],
    ['application/settings.ts', tpl.application(c)],
    ['presentation/http/controllers/settings.controller.ts', tpl.controller(c)],
    ['resources/views/settings.edge', tpl.view(c)],
    ['tests/unit/settings.test.ts', tpl.unitTest(c)],
  ])
  const permission = `permissions.define(${q(c.permission)}, { label: ${q(`${c.label}: görüntüle ve değiştir`)} })`
  const navigation = [
    '{',
    `  id: ${q(`${manifest.id}.settings`)},`,
    `  label: ${q(c.label)},`,
    "  icon: 'ti ti-adjustments',",
    "  route: 'settings.show',",
    `  permission: ${q(c.permission)},`,
    '},',
  ]
  return { label, dir, manifestPath, manifest, c, files, permission, navigation }
}

/** Tanımdan üretir (arayüz). */
export function makeSettingsFrom(o: Target): Plan {
  const { label, dir, manifestPath, manifest, c, files, permission, navigation } = describe(o)
  if (manifest.data.tables.some((t) => t.name === c.table))
    throw new PlanError(`${manifest.id} modülünün ayarları zaten var (${c.table}).`)
  const lay = moduleLayout(dir, label)
  const at = (path: string) => join(dir, path)
  const plan = new Plan(o.root)
  for (const [path, content] of files) plan.create(at(path), content)
  plan.create(
    at(`infrastructure/migrations/${nextMigration(at('infrastructure/migrations'))}_create_${c.table}.sql`),
    tpl.migration(c)
  )
  const defined = manifest.permissions.includes(c.permission)
  plan.edit(manifestPath, (text) => {
    const m = JSON.parse(text) as Manifest
    m.data.tables.push({ name: c.table, scope: 'company' })
    if (!defined) m.permissions.push(c.permission)
    return `${JSON.stringify(m, null, 2)}\n`
  })
  plan.edit(at('contracts/index.ts'), insertAt('exports', "export * from './settings.ts'"))
  addTable(plan, dir, lay, { prop: 'settings', row: 'SettingsRow', file: 'settings', table: c.table })
  plan.edit(at('index.ts'), (text) =>
    insertAt(
      'queries',
      `getSettings(${lay.tables}.settings),`
    )(
      insertAt(
        'commands',
        `updateSettings(${lay.tables}.settings),`
      )(insertAt('imports', "import { getSettings, updateSettings } from './application/settings.ts'")(text))
    )
  )
  if (!defined) plan.edit(at('registration/permissions.ts'), insertAt('permissions', permission))
  plan.edit(at('registration/navigation.ts'), insertAt('navigation', navigation))
  plan.edit(at('presentation/http/routes.ts'), (text) =>
    insertAt('routes', [
      `['GET', '/settings', 'settings.show', p(${q(c.permission)}), settings.show],`,
      `['POST', '/settings', 'settings.update', p(${q(c.permission)}), settings.update],`,
    ])(insertAt('imports', "import * as settings from './controllers/settings.controller.ts'")(text))
  )
  return plan
}

/** Üretilmiş ayarlara alan ekler, etiket ve varsayılanları değiştirir (updateEntityFrom ile aynı kurallar). */
export function updateSettingsFrom(o: Target & { readonly backfill?: Backfill }): Plan {
  const path = join(o.root, o.addons ?? 'addons', o.module, SETTINGS_FILE)
  if (!existsSync(path))
    throw new PlanError('ayarların tanım dosyası yok; yalnızca builder ile üretilmiş ayarlar değiştirilir.')
  const before = describe({ ...o, definition: readSettingsDefinition(readFileSync(path, 'utf8')) })
  const after = describe(o)
  const added = addedFields(before.c.fields, after.c.fields)
  const at = (file: string) => join(after.dir, file)
  const plan = new Plan(o.root)
  for (const [file, content] of after.files)
    if (file === SETTINGS_FILE) plan.edit(at(file), () => content)
    else plan.merge(at(file), before.files.get(file)!, content)
  if (added.length)
    plan.create(
      at(`infrastructure/migrations/${nextMigration(at('infrastructure/migrations'))}_update_${after.c.table}.sql`),
      tpl.alterMigration(after.c, alterColumns(added, o.backfill))
    )
  if (before.permission !== after.permission)
    plan.edit(at('registration/permissions.ts'), (text) =>
      replaceBlock(text, [before.permission], [after.permission], (t) => t)
    )
  if (before.navigation.join() !== after.navigation.join())
    plan.edit(at('registration/navigation.ts'), (text) =>
      replaceBlock(text, before.navigation, after.navigation, (t) => t)
    )
  return plan
}
