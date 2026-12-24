/**
 * atlas make:settings <modül> --fields ...: şirket bazında tek kayıtlık modül ayarları (Modül
 * Kitapçığı modül bölümleri, "Ayarlar"). Kaydedilmemiş ayar varsayılan değerleriyle okunur.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as tpl from '../../templates/settings/index.ts'
import { parseFields } from '../fields.ts'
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

export function makeSettings(o: SettingsOptions): Plan {
  const label = `${o.addons ?? 'addons'}/${o.module}`
  const dir = join(o.root, label)
  const manifestPath = join(dir, 'module.json')
  if (!existsSync(manifestPath)) throw new PlanError(`${label}/module.json bulunamadı.`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
  const table = `${manifest.data.tablePrefix}settings`
  if (manifest.data.tables.some((t) => t.name === table))
    throw new PlanError(`${manifest.id} modülünün ayarları zaten var (${table}).`)
  const fields = parseFields(o.fields, { record: true })
  for (const f of fields) {
    if (f.type === 'code' || f.type === 'relation' || f.type === 'number')
      throw new PlanError(`"${f.name}": ayarlarda ${f.type} türü kullanılamaz`)
    if (f.default === 'today') throw new PlanError(`"${f.name}": ayarlarda sabit bir tarih verin`)
    if (f.required && f.type !== 'bool' && !f.default)
      throw new PlanError(`"${f.name}": zorunlu ayarın varsayılanı olmalı (örnek: ${f.name}:${f.type}!~değer)`)
  }
  const lay = moduleLayout(dir, label)
  const permission = `${manifest.id}.settings.manage`
  const c: tpl.SettingsContext = {
    module: { id: manifest.id, name: manifest.name },
    pascal: `${pascal(manifest.id)}Settings`,
    label: o.label?.trim() || `${manifest.name} ayarları`,
    table,
    permission,
    fields,
  }
  const at = (path: string) => join(dir, path)
  const plan = new Plan(o.root)
  plan.create(
    at(`infrastructure/migrations/${nextMigration(at('infrastructure/migrations'))}_create_${table}.sql`),
    tpl.migration(c)
  )
  plan.create(at('contracts/settings.ts'), tpl.contracts(c))
  plan.create(at('application/settings.ts'), tpl.application(c))
  plan.create(at('presentation/http/controllers/settings.controller.ts'), tpl.controller(c))
  plan.create(at('resources/views/settings.edge'), tpl.view(c))
  plan.create(at('tests/unit/settings.test.ts'), tpl.unitTest(c))
  plan.edit(manifestPath, (text) => {
    const m = JSON.parse(text) as Manifest
    m.data.tables.push({ name: table, scope: 'company' })
    if (!m.permissions.includes(permission)) m.permissions.push(permission)
    return `${JSON.stringify(m, null, 2)}\n`
  })
  plan.edit(at('contracts/index.ts'), insertAt('exports', "export * from './settings.ts'"))
  addTable(plan, dir, lay, { prop: 'settings', row: 'SettingsRow', file: 'settings', table })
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
  if (!manifest.permissions.includes(permission))
    plan.edit(
      at('registration/permissions.ts'),
      insertAt(
        'permissions',
        `permissions.define(${q(permission)}, { label: ${q(`${c.label}: görüntüle ve değiştir`)} })`
      )
    )
  plan.edit(
    at('registration/navigation.ts'),
    insertAt('navigation', [
      '{',
      `  id: ${q(`${manifest.id}.settings`)},`,
      `  label: ${q(c.label)},`,
      "  icon: 'ti ti-adjustments',",
      "  route: 'settings.show',",
      `  permission: ${q(permission)},`,
      '},',
    ])
  )
  plan.edit(at('presentation/http/routes.ts'), (text) =>
    insertAt('routes', [
      `['GET', '/settings', 'settings.show', p(${q(permission)}), settings.show],`,
      `['POST', '/settings', 'settings.update', p(${q(permission)}), settings.update],`,
    ])(insertAt('imports', "import * as settings from './controllers/settings.controller.ts'")(text))
  )
  return plan
}
