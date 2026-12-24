/**
 * atlas make:command | make:query | make:event | make:migration | make:permission (Mimari Kitapçık 9.3):
 * builder ile üretilmiş bir modüle tek parça ekler ve `// atlas:` işaretçileriyle kayıt dosyalarına bağlar.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import * as tpl from '../../templates/parts/index.ts'
import { parseFields, type Field } from '../fields.ts'
import { camel, KEBAB, pascal, q, snake } from '../naming.ts'
import { insertAt, Plan, PlanError } from '../plan.ts'
import { moduleLayout } from './entity.ts'

interface Manifest {
  id: string
  name: string
  capabilities?: string[]
  events?: { publishes?: Array<{ name: string; realtime?: boolean }>; subscribes?: string[] }
  permissions: string[]
}

export interface PartBase {
  readonly root: string
  readonly module: string
  readonly name: string
  readonly addons?: string
}

const PERMISSION = /^[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/

function load(o: PartBase) {
  const dir = join(o.root, o.addons ?? 'addons', o.module)
  const manifestPath = join(dir, 'module.json')
  if (!existsSync(manifestPath)) throw new PlanError(`${o.addons ?? 'addons'}/${o.module}/module.json bulunamadı.`)
  if (!KEBAB.test(o.name)) throw new PlanError(`"${o.name}": ad küçük harf ve tire olmalı (örnek: close-warehouse)`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
  const at = (path: string) => join(dir, path)
  return { dir, manifestPath, manifest, at, plan: new Plan(o.root) }
}

/** "warehouse.close" → "depo.warehouse.close"; tam ad verilirse modül önekini denetler. */
function permissionName(moduleId: string, raw: string): string {
  const full = raw.startsWith(`${moduleId}.`) ? raw.slice(moduleId.length + 1) : raw
  if (!PERMISSION.test(full))
    throw new PlanError(`"${raw}": izin <kaynak>.<eylem> biçiminde olmalı (örnek: warehouse.close)`)
  return `${moduleId}.${full}`
}

/** İzni manifeste ve registration/permissions.ts'e ekler (zaten varsa dokunmaz). */
function addPermission(
  plan: Plan,
  paths: { manifest: string; registration: string },
  manifest: Manifest,
  name: string,
  label: string
) {
  if (manifest.permissions.includes(name)) return
  plan.edit(paths.manifest, (text) => {
    const m = JSON.parse(text) as Manifest
    if (!m.permissions.includes(name)) m.permissions.push(name)
    return `${JSON.stringify(m, null, 2)}\n`
  })
  plan.edit(paths.registration, insertAt('permissions', `permissions.define(${q(name)}, { label: ${q(label)} })`))
}

// --- make:command / make:query ------------------------------------------------------------------

export interface MessageOptions extends PartBase {
  readonly kind: 'command' | 'query'
  readonly fields?: string
  /** <kaynak>.<eylem> ya da tam ad; verilmezse <ad>.execute (komut) / <ad>.read (sorgu) */
  readonly permission?: string
  readonly public?: boolean
  readonly label?: string
}

export function makeMessage(o: MessageOptions): Plan {
  const { dir, manifest, manifestPath, at, plan } = load(o)
  if (o.public && o.permission) throw new PlanError('--public ve --permission birlikte verilemez')
  const fields: Field[] = o.fields ? parseFields(o.fields, { allow: ['id'] }) : []
  const permission = o.public
    ? null
    : permissionName(manifest.id, o.permission ?? `${o.name}.${o.kind === 'command' ? 'execute' : 'read'}`)
  const lay = moduleLayout(dir, `${o.addons ?? 'addons'}/${o.module}`)
  const folder = o.kind === 'command' ? 'commands' : 'queries'
  const c: tpl.MessageContext = {
    module: { id: manifest.id, name: manifest.name },
    name: o.name,
    pascal: pascal(o.name),
    camel: camel(o.name),
    message: `${manifest.id}.${o.name}.v1`,
    kind: o.kind,
    permission,
    fields,
    tablesType: lay.tablesType,
    tablesFile: basename(lay.tableTypes),
  }
  plan.create(at(`contracts/${o.name}.ts`), tpl.messageContract(c))
  plan.create(at(`application/${folder}/${o.name}.ts`), tpl.messageHandler(c))
  plan.create(at(`tests/unit/${o.name}.test.ts`), tpl.messageTest(c))
  plan.edit(at('contracts/index.ts'), insertAt('exports', `export * from './${o.name}.ts'`))
  plan.edit(at('index.ts'), (text) =>
    insertAt(
      folder === 'commands' ? 'commands' : 'queries',
      `${c.camel}Handler(${lay.tables}),`
    )(insertAt('imports', `import { ${c.camel}Handler } from './application/${folder}/${o.name}.ts'`)(text))
  )
  if (permission)
    addPermission(
      plan,
      { manifest: manifestPath, registration: at('registration/permissions.ts') },
      manifest,
      permission,
      o.label?.trim() || `${c.pascal} (${o.kind === 'command' ? 'komut' : 'sorgu'})`
    )
  return plan
}

// --- make:event ---------------------------------------------------------------------------------

export interface EventOptions extends PartBase {
  readonly fields: string
  readonly realtime?: boolean
}

export function makeEvent(o: EventOptions): Plan {
  const { manifest, manifestPath, at, plan } = load(o)
  const event = `${manifest.id}.${o.name}.v1`
  if (manifest.events?.publishes?.some((e) => e.name === event)) throw new PlanError(`${event} zaten yayımlanıyor.`)
  const c: tpl.EventContext = {
    module: { id: manifest.id, name: manifest.name },
    name: o.name,
    pascal: `${pascal(o.name)}V1`,
    event,
    fields: parseFields(o.fields),
  }
  plan.create(at(`contracts/events/${o.name}.v1.ts`), tpl.eventContract(c))
  plan.create(at(`tests/unit/${o.name}.event.test.ts`), tpl.eventTest(c))
  plan.edit(at('contracts/index.ts'), insertAt('exports', `export * from './events/${o.name}.v1.ts'`))
  plan.edit(manifestPath, (text) => {
    const m = JSON.parse(text) as Manifest
    m.events ??= {}
    m.events.publishes ??= []
    m.events.subscribes ??= []
    m.events.publishes.push({ name: event, realtime: o.realtime === true })
    m.capabilities ??= []
    if (!m.capabilities.includes('events')) m.capabilities.push('events')
    return `${JSON.stringify(m, null, 2)}\n`
  })
  return plan
}

// --- make:migration -----------------------------------------------------------------------------

export interface MigrationOptions extends PartBase {
  readonly label?: string
}

export function makeMigration(o: MigrationOptions): Plan {
  const { manifest, at, plan } = load(o)
  const dir = at('infrastructure/migrations')
  const used = existsSync(dir)
    ? readdirSync(dir)
        .map((f) => /^(\d{4})_/.exec(f)?.[1])
        .filter((n): n is string => !!n)
        .map(Number)
    : []
  const next = String((used.length ? Math.max(...used) : 0) + 1).padStart(4, '0')
  plan.create(
    join(dir, `${next}_${snake(o.name)}.sql`),
    tpl.emptyMigration({ id: manifest.id, name: manifest.name }, o.label?.trim() || o.name)
  )
  return plan
}

// --- make:permission ----------------------------------------------------------------------------

export interface PermissionOptions extends Omit<PartBase, 'name'> {
  /** <kaynak>.<eylem> ya da tam ad */
  readonly name: string
  readonly label: string
}

export function makePermission(o: PermissionOptions): Plan {
  const { manifest, manifestPath, at, plan } = load({ ...o, name: 'x' })
  const name = permissionName(manifest.id, o.name)
  if (manifest.permissions.includes(name)) throw new PlanError(`${name} izni zaten var.`)
  if (!o.label.trim()) throw new PlanError('--label gerekli (izin listesinde görünen ad)')
  addPermission(
    plan,
    { manifest: manifestPath, registration: at('registration/permissions.ts') },
    manifest,
    name,
    o.label.trim()
  )
  return plan
}
