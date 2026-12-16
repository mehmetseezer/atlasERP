import { existsSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve as resolvePath } from 'node:path'
import semver from 'semver'
import type { ValidationIssue } from '@atlas/kernel'
import { MODULE_CAPABILITIES, type ModuleCapability, type ModuleManifest } from '@atlas/sdk'

const MODULE_ID = /^[a-z][a-z0-9_]*$/
const EVENT_NAME = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9-]*\.v[1-9][0-9]*$/
const PERMISSION_NAME = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/
const TABLE_NAME = /^[a-z][a-z0-9_]*$/
const SCOPES = ['global', 'company', 'shared', 'user'] as const
const TRUST = ['core', 'internal', 'external'] as const

export interface ManifestValidationContext {
  /** Modül klasörünün adı; id ile aynı olmalıdır. */
  readonly folderName: string
  readonly moduleDir: string
  readonly coreVersion: string
  readonly sdkVersion: string
}

export type ManifestValidationResult =
  | { readonly ok: true; readonly manifest: ModuleManifest }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] }

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isString = (v: unknown): v is string => typeof v === 'string' && v.length > 0

/**
 * module.json doğrulaması (PDF 5.1 tablo ve 5.7 kontrol listesinin manifest
 * kısmı). Tüm sorunlar toplanır; tek tek değil hep birlikte raporlanır.
 */
export function validateManifest(raw: unknown, ctx: ManifestValidationContext): ManifestValidationResult {
  const issues: ValidationIssue[] = []
  const issue = (path: string, message: string) => issues.push({ path, message })

  if (!isObject(raw)) return { ok: false, issues: [{ path: '$', message: 'manifest bir JSON nesnesi olmalı' }] }

  // id
  const id = raw.id
  if (!isString(id) || !MODULE_ID.test(id)) issue('id', 'küçük harf, rakam ve _ içeren bir kimlik olmalı')
  else if (id !== ctx.folderName) issue('id', `klasör adıyla aynı olmalı ("${ctx.folderName}")`)
  const moduleId = isString(id) ? id : ctx.folderName

  if (!isString(raw.name)) issue('name', 'zorunlu')
  if (!isString(raw.version) || !semver.valid(raw.version)) issue('version', 'geçerli bir semver olmalı')

  // entry
  if (!isString(raw.entry)) issue('entry', 'zorunlu')
  else {
    const entryPath = resolvePath(ctx.moduleDir, raw.entry)
    const rel = relative(ctx.moduleDir, entryPath)
    if (rel.startsWith('..') || isAbsolute(rel)) issue('entry', 'modül klasörünün içinde olmalı')
    else if (!existsSync(entryPath) || !statSync(entryPath).isFile()) issue('entry', `dosya bulunamadı: ${raw.entry}`)
  }

  // trust
  if (!TRUST.includes(raw.trust as (typeof TRUST)[number])) issue('trust', `şunlardan biri olmalı: ${TRUST.join(', ')}`)
  else if (raw.trust === 'external') issue('trust', 'v1’de external modüller desteklenmez')

  // platform
  const platform = isObject(raw.platform) ? raw.platform : undefined
  if (!platform) issue('platform', 'zorunlu ({ core, sdk })')
  else {
    for (const [key, actual] of [
      ['core', ctx.coreVersion],
      ['sdk', ctx.sdkVersion],
    ] as const) {
      const range = platform[key]
      if (!isString(range) || !semver.validRange(range)) issue(`platform.${key}`, 'geçerli bir semver aralığı olmalı')
      else if (!semver.satisfies(actual, range)) issue(`platform.${key}`, `${key} ${actual} bu aralığı karşılamıyor: ${range}`)
    }
  }

  // dependencies
  const deps = raw.dependencies === undefined ? {} : raw.dependencies
  const required: Record<string, string> = {}
  const optional: Record<string, string> = {}
  if (!isObject(deps)) issue('dependencies', 'nesne olmalı')
  else {
    for (const kind of ['required', 'optional'] as const) {
      const group = deps[kind] === undefined ? {} : deps[kind]
      if (!isObject(group)) {
        issue(`dependencies.${kind}`, 'nesne olmalı')
        continue
      }
      for (const [dep, range] of Object.entries(group)) {
        if (!MODULE_ID.test(dep)) issue(`dependencies.${kind}.${dep}`, 'geçersiz modül kimliği')
        else if (dep === moduleId) issue(`dependencies.${kind}.${dep}`, 'modül kendisine bağımlı olamaz')
        else if (!isString(range) || !semver.validRange(range)) issue(`dependencies.${kind}.${dep}`, 'geçerli bir semver aralığı olmalı')
        else (kind === 'required' ? required : optional)[dep] = range
      }
    }
    for (const dep of Object.keys(required)) {
      if (dep in optional) issue(`dependencies.optional.${dep}`, 'hem required hem optional olamaz')
    }
  }

  // capabilities
  const capabilities = raw.capabilities === undefined ? [] : raw.capabilities
  if (!Array.isArray(capabilities)) issue('capabilities', 'dizi olmalı')
  else {
    capabilities.forEach((c, i) => {
      if (!MODULE_CAPABILITIES.includes(c as ModuleCapability)) {
        issue(`capabilities[${i}]`, `bilinmeyen kabiliyet "${String(c)}" (${MODULE_CAPABILITIES.join(', ')})`)
      }
    })
    if (new Set(capabilities).size !== capabilities.length) issue('capabilities', 'tekrar eden değer var')
  }

  // data
  const data = raw.data === undefined ? { tablePrefix: `${moduleId}_`, tables: [] } : raw.data
  const tables: Array<{ name: string; scope: (typeof SCOPES)[number] }> = []
  let tablePrefix = `${moduleId}_`
  if (!isObject(data)) issue('data', 'nesne olmalı')
  else {
    if (data.tablePrefix !== undefined && data.tablePrefix !== `${moduleId}_`) {
      issue('data.tablePrefix', `"${moduleId}_" olmalı`)
    }
    tablePrefix = `${moduleId}_`
    const list = data.tables === undefined ? [] : data.tables
    if (!Array.isArray(list)) issue('data.tables', 'dizi olmalı')
    else {
      const seen = new Set<string>()
      list.forEach((t, i) => {
        if (!isObject(t) || !isString(t.name)) return issue(`data.tables[${i}]`, '{ name, scope } olmalı')
        if (!TABLE_NAME.test(t.name) || !t.name.startsWith(tablePrefix)) {
          issue(`data.tables[${i}].name`, `"${tablePrefix}" önekiyle başlamalı: ${t.name}`)
        }
        if (!SCOPES.includes(t.scope as (typeof SCOPES)[number])) {
          issue(`data.tables[${i}].scope`, `şunlardan biri olmalı: ${SCOPES.join(', ')}`)
        }
        if (seen.has(t.name)) issue(`data.tables[${i}].name`, `tekrar eden tablo: ${t.name}`)
        seen.add(t.name)
        tables.push({ name: t.name, scope: t.scope as (typeof SCOPES)[number] })
      })
    }
  }

  // events
  const events = raw.events === undefined ? {} : raw.events
  const publishes: Array<{ name: string; realtime?: boolean }> = []
  const subscribes: string[] = []
  if (!isObject(events)) issue('events', 'nesne olmalı')
  else {
    const pub = events.publishes === undefined ? [] : events.publishes
    if (!Array.isArray(pub)) issue('events.publishes', 'dizi olmalı')
    else
      pub.forEach((e, i) => {
        const name = isObject(e) ? e.name : e
        if (!isString(name) || !EVENT_NAME.test(name)) return issue(`events.publishes[${i}]`, '<modül>.<olay>.v<n> biçiminde olmalı')
        if (!name.startsWith(`${moduleId}.`)) issue(`events.publishes[${i}]`, `"${moduleId}." önekiyle başlamalı`)
        publishes.push({ name, ...(isObject(e) && typeof e.realtime === 'boolean' ? { realtime: e.realtime } : {}) })
      })
    const sub = events.subscribes === undefined ? [] : events.subscribes
    if (!Array.isArray(sub)) issue('events.subscribes', 'dizi olmalı')
    else
      sub.forEach((name, i) => {
        if (!isString(name) || !EVENT_NAME.test(name)) issue(`events.subscribes[${i}]`, '<modül>.<olay>.v<n> biçiminde olmalı')
        else subscribes.push(name)
      })
    if ((publishes.length > 0 || subscribes.length > 0) && Array.isArray(capabilities) && !capabilities.includes('events')) {
      issue('capabilities', 'olay yayımlayan/dinleyen modül "events" kabiliyetini bildirmeli')
    }
  }

  // permissions
  const permissions = raw.permissions === undefined ? [] : raw.permissions
  if (!Array.isArray(permissions)) issue('permissions', 'dizi olmalı')
  else {
    permissions.forEach((p, i) => {
      if (!isString(p) || !PERMISSION_NAME.test(p)) issue(`permissions[${i}]`, '<modül>.<kaynak>.<eylem> biçiminde olmalı')
      else if (!p.startsWith(`${moduleId}.`)) issue(`permissions[${i}]`, `"${moduleId}." önekiyle başlamalı`)
    })
    if (new Set(permissions).size !== permissions.length) issue('permissions', 'tekrar eden izin var')
  }

  if (issues.length > 0) return { ok: false, issues }

  const manifest: ModuleManifest = deepFreeze({
    id: moduleId,
    name: raw.name as string,
    version: raw.version as string,
    entry: raw.entry as string,
    trust: raw.trust as ModuleManifest['trust'],
    platform: { core: platform!.core as string, sdk: platform!.sdk as string },
    dependencies: { required, optional },
    capabilities: capabilities as ModuleCapability[],
    data: { tablePrefix, tables },
    events: { publishes, subscribes },
    permissions: permissions as string[],
  })
  return { ok: true, manifest }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v)
    Object.freeze(value)
  }
  return value
}
