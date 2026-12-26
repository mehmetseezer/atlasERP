/**
 * Tasarlanan sayfa (Mimari Kitapçık 14.4): bölüm, kutucuk, tablo, grafik, süzgeç ve hazır bloklardan oluşan ağaç.
 * Tanım `addons/<modül>/builder/pages/<sayfa>.json` dosyasındadır; blok türleri packages/ui/registry.json `page`
 * alanından gelir. Kaynaklar modülün ve bağımlı olabileceği modüllerin liste sorgularıdır: alanlar sözleşmeden,
 * etiket ve seçenekler (builder ile üretildiyse) kaydın tanımından okunur. Veri yolu sorgudur, tabloya erişilmez.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHART_LOOKS } from '@atlas/sdk'
import type { PageBlock, PageCondition, PageDefinition, PageField, PageJoin, PageSource, SectionBlock, StaticBlock, StaticValue } from '@atlas/sdk'
import { loadRegistry, type RegistryEntry } from '@atlas/ui'
import { CONTRACT_FIELDS, CONTRACT_RECORDS, contractValue } from './contract-names.ts'
import { leavesOf, type Leaf } from './contracts.ts'
import { checkDefinition, DEFINITION_VERSION, readDefinition } from './definition.ts'
import { checkLabel } from './fields.ts'
import { ICON, KEBAB, kebab, plural } from './naming.ts'
import { checkCss, checkJs, PAGE_STYLES, pageModule, scopedCss, stamp, type PageCode } from './page-code.ts'
import { joinedSources, type JoinInput } from './page-joins.ts'
import { PlanError } from './plan.ts'
import { listContract } from './relations.ts'

// --- Tanım biçimi -----------------------------------------------------------------------------

/** Öğenin kendi CSS'i ve JS'i yalnızca dosyadadır; sayfanın çalışma tanımına girmez (page-code.ts). */
interface Coded {
  readonly css?: string
  readonly js?: string
}
export interface SectionInput extends Omit<SectionBlock, 'blocks'>, Coded {
  readonly blocks: readonly PageBlockInput[]
}
/** Dosyadaki blok: `static` bloğun partial'ı yazılmaz, kayıt defterinden gelir. */
export type PageBlockInput = SectionInput | (Exclude<PageBlock, SectionBlock | StaticBlock> & Coded) | (Omit<StaticBlock, 'partial'> & Coded)
export interface PageInput {
  readonly version: number
  readonly id: string
  readonly title: string
  readonly icon?: string
  /** Sorgu tasarımcısının birleşik kaynakları (page-joins.ts); bloklar bunları kaynak olarak kullanır */
  readonly joins?: readonly JoinInput[]
  readonly blocks: readonly PageBlockInput[]
}

export const pagePath = (id: string) => `builder/pages/${id}.json`
export const MAX_DEPTH = 3
const MAX_BLOCKS = 60
export const STAT_COLORS = ['blue', 'emerald', 'amber', 'rose'] as const
const CONDITIONS: ReadonlyArray<PageCondition['is']> = ['in', 'not-in', 'empty', 'filled', 'past', 'future', 'month', 'within', 'gte', 'lte']
/** Yalnızca bu türden alanda kurulabilen koşullar */
const CONDITION_KINDS: Readonly<Record<string, PageField['kind']>> = { past: 'date', future: 'date', month: 'date', within: 'date', gte: 'number', lte: 'number' }
export const PROGRESS_COLORS = ['success', 'warning', 'error'] as const
const SECTION_LOOKS = ['card', 'accordion', 'tabs']

/** Sayfa tasarımında kullanılabilen kayıt defteri blokları */
export const pageBlocks = (): Record<string, RegistryEntry> =>
  Object.fromEntries(Object.entries(loadRegistry().components).filter(([, x]) => x.page))

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Biçim denetimi: bilinmeyen anahtar ve yanlış tür yeriyle bildirilir. */
function check(at: string, value: unknown, keys: Record<string, 'string' | 'number' | 'strings' | 'array' | 'object' | 'boolean'>): Record<string, unknown> {
  if (!isObject(value)) throw new PlanError(`${at}: nesne olmalı`)
  for (const k of Object.keys(value)) if (!(k in keys) && !(`${k}?` in keys)) throw new PlanError(`${at}: bilinmeyen anahtar "${k}"`)
  for (const [k, type] of Object.entries(keys)) {
    const name = k.replace('?', '')
    const v = value[name]
    if (v === undefined && k.endsWith('?')) continue
    const ok =
      type === 'strings' ? Array.isArray(v) && v.every((x) => typeof x === 'string') : type === 'array' ? Array.isArray(v) : type === 'object' ? isObject(v) : typeof v === type
    if (!ok) throw new PlanError(`${at}.${name}: ${{ string: 'metin', number: 'sayı', strings: 'metin listesi', array: 'liste', object: 'nesne', boolean: 'evet ya da hayır' }[type]} olmalı`)
  }
  return value
}

/** Her öğede bulunanlar */
const COMMON = { 'span?': 'number', 'name?': 'string', 'style?': 'object', 'css?': 'string', 'js?': 'string' } as const
const BOUND = { 'type': 'string', ...COMMON, 'source': 'string', 'title?': 'string', 'where?': 'array' } as const
const SHAPES = {
  'section': { 'type': 'string', ...COMMON, 'title?': 'string', 'columns?': 'number', 'look?': 'string', 'closed?': 'boolean', 'blocks': 'array' },
  'stat-card': { ...BOUND, 'measure?': 'string', 'calc?': 'string', 'icon?': 'string', 'color?': 'string' },
  'data-table': { ...BOUND, 'columns': 'strings', 'sort?': 'string', 'limit?': 'number' },
  'chart': { ...BOUND, 'group': 'string', 'look?': 'string', 'period?': 'string', 'split?': 'string', 'measure?': 'string', 'calc?': 'string', 'against?': 'string', 'target?': 'number', 'average?': 'boolean', 'trend?': 'boolean', 'size?': 'string', 'limit?': 'number' },
  'progress': { ...BOUND, 'measure?': 'string', 'color?': 'string' },
  'records': { ...BOUND, 'look?': 'string', 'main': 'string', 'detail?': 'string', 'badge?': 'string', 'date?': 'string', 'sort?': 'string', 'limit?': 'number' },
  'board': { ...BOUND, 'group': 'string', 'main': 'string', 'detail?': 'string', 'measure?': 'string', 'limit?': 'number' },
  'calendar': { ...BOUND, 'date': 'string', 'main': 'string' },
  'summary': { ...BOUND, 'groups': 'strings', 'values': 'array', 'period?': 'string', 'ranked?': 'boolean', 'limit?': 'number' },
  'form-field': { 'type': 'string', ...COMMON, 'source': 'string', 'field': 'string', 'label?': 'string' },
  'static': { 'type': 'string', ...COMMON, 'block': 'string', 'props': 'object' },
} as const satisfies Record<PageBlock['type'], Parameters<typeof check>[2]>

export function readPageInput(text: string): PageInput {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new PlanError(`sayfa tanımı geçerli JSON değil: ${(error as Error).message}`)
  }
  const d = check('sayfa', value, { 'version': 'number', 'id': 'string', 'title': 'string', 'icon?': 'string', 'joins?': 'array', 'blocks': 'array' })
  if (d.version !== DEFINITION_VERSION) throw new PlanError(`sayfa sürümü ${String(d.version)} desteklenmiyor (beklenen: ${DEFINITION_VERSION})`)
  ;((d.joins ?? []) as unknown[]).forEach((j, i) => {
    const join = check(`joins[${i}]`, j, { 'id': 'string', 'label': 'string', 'from': 'string', 'links': 'array' })
    ;(join.links as unknown[]).forEach((l, k) => check(`joins[${i}].links[${k}]`, l, { 'as': 'string', 'source': 'string', 'from': 'string', 'to': 'string', 'label?': 'string', 'required?': 'boolean' }))
  })
  let count = 0
  const visit = (list: readonly unknown[], at: string, depth: number) =>
    list.forEach((b, i) => {
      const here = `${at}[${i}]`
      const type = isObject(b) ? String(b.type) : ''
      if (!Object.hasOwn(SHAPES, type)) throw new PlanError(`${here}: bilinmeyen blok türü "${type}" (${Object.keys(SHAPES).join(', ')})`)
      const block = check(here, b, SHAPES[type as keyof typeof SHAPES])
      if (++count > MAX_BLOCKS) throw new PlanError(`sayfada en çok ${MAX_BLOCKS} blok olabilir`)
      ;((block.where ?? []) as unknown[]).forEach((c, j) => check(`${here}.where[${j}]`, c, { 'field': 'string', 'is': 'string', 'values?': 'strings' }))
      if (type === 'summary') (block.values as unknown[]).forEach((v, j) => check(`${here}.values[${j}]`, v, { 'field?': 'string', 'calc?': 'string' }))
      if (type !== 'section') return
      if (depth >= MAX_DEPTH) throw new PlanError(`${here}: bölümler en çok ${MAX_DEPTH} kat iç içe olabilir`)
      visit(block.blocks as unknown[], `${here}.blocks`, depth + 1)
    })
  visit(d.blocks as unknown[], 'blocks', 0)
  return value as PageInput
}

// --- Kaynaklar --------------------------------------------------------------------------------

export interface SourceChoice extends PageSource {
  /** visit ya da contacts.partner */
  readonly id: string
  readonly module: string
  /** Liste sorgusu: ListVisits, servis.list-visits.v1 */
  readonly const: string
  readonly query: string
}

/** Etiketi olmayan sözleşme alanının türü addan tahmin edilir; ondalık ve tarih sözleşmelerde metindir. */
const NUMBER = /(amount|total|price|cost|qty|quantity|balance|rate|debit|credit|limit|percent)$/i
const DATE = /(On|At|Date)$|^date$/
function contractField(leaf: Leaf, entity: string, refOf: (name: string) => string | undefined): PageField | undefined {
  const { path, shape } = leaf
  const base = { name: path, label: CONTRACT_FIELDS[path] ?? path }
  if (shape.kind === 'enum') return { ...base, kind: 'enum', options: Object.fromEntries(shape.values.map((v) => [v, contractValue(entity, path, v)])) }
  if (shape.kind === 'boolean') return { ...base, kind: 'bool' }
  if (shape.kind === 'number') return { ...base, kind: 'number', digits: 0 }
  if (shape.kind !== 'string') return undefined
  const target = path.endsWith('Id') ? refOf(kebab(path.slice(0, -2))) : undefined
  if (target) return { ...base, kind: 'ref', source: target }
  // Karşılığı bilinmeyen kimlik ekranda anlamsızdır.
  if (/Id$/.test(path)) return undefined
  if (NUMBER.test(path)) return { ...base, kind: 'number', digits: /(qty|quantity|rate|percent)$/i.test(path) ? 0 : 2 }
  return { ...base, kind: DATE.test(path) ? 'date' : 'text' }
}

/** Kaydın builder tanımından etiketli alanlar; yalnızca liste sonucunda bulunanlar kalır. */
function definedFields(dir: string, module: string, own: string, entity: string, names: ReadonlySet<string>) {
  const path = join(dir, `builder/${entity}.json`)
  if (!existsSync(path)) return undefined
  const d = readDefinition(readFileSync(path, 'utf8'))
  const { fields, machine, lines } = checkDefinition(d)
  const digits = (type: string) => (type === 'money' ? 2 : 0)
  const out: PageField[] = fields.map((f): PageField => {
    const base = { name: f.name, label: f.label }
    if (f.type === 'select') return { ...base, kind: 'enum', options: Object.fromEntries((f.options ?? []).map((o) => [o.value, o.label])) }
    // Başka modülün tanımındaki kısa hedef o modülün kaydıdır.
    if (f.target) {
      const target = f.target.module ?? module
      return { ...base, kind: 'ref', source: target === own ? f.target.entity : `${target}.${f.target.entity}` }
    }
    if (f.type === 'bool' || f.type === 'date') return { ...base, kind: f.type }
    return ['int', 'decimal', 'money'].includes(f.type) ? { ...base, kind: 'number', digits: digits(f.type) } : { ...base, kind: 'text' }
  })
  if (machine) out.push({ name: 'status', label: 'Durum', kind: 'enum', options: Object.fromEntries(machine.states.map((s) => [s.id, s.label])) })
  for (const t of lines?.totals ?? []) out.push({ name: t.name, label: t.label, kind: 'number', digits: digits(t.type) })
  out.push({ name: 'createdAt', label: 'Açılış tarihi', kind: 'date' })
  return { label: d.pluralLabel || d.label || d.name, plural: d.plural ?? plural(d.name), fields: out.filter((f) => names.has(f.name)) }
}

/** Kayıt ekranı olan liste adresi: ['GET', '/partners/:id', 'partners.show', …] */
function listPath(dir: string, entity: string): string | undefined {
  const path = join(dir, 'presentation/http/routes.ts')
  const routes = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const name = plural(entity)
  for (const m of routes.matchAll(/'GET',\s*'(\/[\w-]+)\/:id',\s*'([\w-]+)\.show'/g)) if (m[2] === name || m[1] === `/${name}`) return m[1]
  return undefined
}

/** Alanın adı kaydın adı değil, belgedeki rolüdür */
const ROLES: Readonly<Record<string, string>> = { customer: 'partner', supplier: 'partner' }
const SKIPPED = new Set(['id', 'companyId', 'version', 'updatedAt'])

/** `targets`: erişilebilen kayıt türleri (relationChoices): partner ya da contacts.partner */
export function resolveSources(o: { readonly addonsDir: string; readonly module: string; readonly targets: readonly string[] }): SourceChoice[] {
  // Kendi modülündeki kayıt, aynı adlı başka modül kaydından önce gelir.
  const ordered = o.targets.toSorted((a, b) => Number(a.includes('.')) - Number(b.includes('.')))
  const nameOfTarget = (t: string) => (t.includes('.') ? t : `${o.module}.${t}`).split('.') as [string, string]
  /** `categoryId` önce kendi modülündeki kategoridir; orada yoksa yalnızca tek bir modülde bulunan kayıt sayılır. */
  const refOf = (module: string, entity: string) => (name: string) => {
    const wanted = ROLES[name] ?? name
    const own = ordered.filter((t) => nameOfTarget(t)[0] === module)
    const exact = own.find((t) => nameOfTarget(t)[1] === wanted)
    const near = own.filter((t) => nameOfTarget(t)[1] !== entity && nameOfTarget(t)[1].endsWith(`-${wanted}`))
    const anywhere = ordered.filter((t) => nameOfTarget(t)[1] === wanted)
    return exact ?? (near.length === 1 ? near[0] : undefined) ?? (anywhere.length === 1 ? anywhere[0] : undefined)
  }
  const nameOf = (dir: string) => (JSON.parse(readFileSync(join(dir, 'module.json'), 'utf8')) as { name: string }).name
  return ordered.map((id): SourceChoice => {
    const [entity = '', foreign] = id.split('.').reverse()
    const module = foreign ?? o.module
    const dir = join(o.addonsDir, module)
    const list = listContract(dir, entity, !!foreign)
    const leaves = leavesOf(list.item, { arrays: false }).filter((l) => !SKIPPED.has(l.path))
    const defined = definedFields(dir, module, o.module, entity, new Set(leaves.map((l) => l.path)))
    const path = defined ? `/${defined.plural}` : listPath(dir, entity)
    const fields = defined?.fields ?? leaves.flatMap((l) => contractField(l, entity, refOf(module, entity)) ?? [])
    return {
      id,
      module,
      const: list.const,
      query: list.name,
      label: `${foreign ? `${nameOf(dir)}: ` : ''}${defined?.label ?? CONTRACT_RECORDS[`${module}.${entity}`] ?? entity}`,
      labels: list.labels,
      ...(path ? { href: `/${module}${path}` } : {}),
      // Hedefi erişilemeyen bağlantının etiketi okunamaz.
      fields: fields.filter((f) => f.kind !== 'ref' || o.targets.includes(f.source!)),
    }
  })
}

// --- Çözümleme --------------------------------------------------------------------------------

export interface ResolvedPage {
  readonly input: PageInput
  readonly icon: string
  readonly page: PageDefinition
  /** Öğelerin CSS ve JS'i; dosya içeriği olarak, yoksa boş metin */
  readonly css: string
  readonly js: string
  /** Sayfanın okuduğu kaynaklar; etiketi gösterilen bağlı kayıtlar dahil */
  readonly sources: readonly SourceChoice[]
}

const URL = /^(\/(?!\/)|https:\/\/)[^\s"'<>\\]*$/

/** "Metin | /adres" satırları */
const linksOf = (at: string, value: string) =>
  value.split('\n').flatMap((line, i) => {
    if (!line.trim()) return []
    const [text = '', href = '', ...rest] = line.split('|').map((x) => x.trim())
    if (!text || rest.length || !URL.test(href)) throw new PlanError(`${at}: ${i + 1}. satır "Metin | /adres" biçiminde olmalı`)
    return [{ text, href }]
  })

function staticProps(at: string, block: string, props: Readonly<Record<string, unknown>>): { partial: string; props: Record<string, StaticValue> } {
  const entry = pageBlocks()[block]
  if (!entry?.page?.length) throw new PlanError(`${at}: "${block}" bloğu sayfada kullanılamaz`)
  const out: Record<string, StaticValue> = {}
  for (const [name, value] of Object.entries(props)) {
    const schema = entry.page.includes(name) ? entry.props[name] : undefined
    if (!schema) throw new PlanError(`${at}: "${name}" özelliği yok (${entry.page.join(', ')})`)
    if (value === '') continue
    if (schema.type === 'boolean') {
      if (typeof value !== 'boolean') throw new PlanError(`${at}.${name}: evet ya da hayır olmalı`)
      out[name] = value
      continue
    }
    if (typeof value !== 'string') throw new PlanError(`${at}.${name}: metin olmalı`)
    if (schema.type === 'enum' && !schema.values?.includes(value)) throw new PlanError(`${at}.${name}: ${schema.values?.join(', ')} değerlerinden biri olmalı`)
    if (schema.type === 'icon' && !ICON.test(value)) throw new PlanError(`${at}.${name}: simge biçimi uygun değil (örnek: ti ti-box)`)
    if (schema.type === 'url' && !URL.test(value)) throw new PlanError(`${at}.${name}: adres / ya da https:// ile başlamalı`)
    if (schema.type === 'path' && (!URL.test(value) || !value.startsWith('/'))) throw new PlanError(`${at}.${name}: görsel bu sunucudan olmalı; adres / ile başlar`)
    if (schema.type === 'number' && !/^\d{1,9}(\.\d{1,4})?$/.test(value)) throw new PlanError(`${at}.${name}: sayı olmalı`)
    if (schema.type === 'string' && value.length > 500) throw new PlanError(`${at}.${name}: en çok 500 karakter`)
    if (['lines', 'links'].includes(schema.type) && value.length > 4000) throw new PlanError(`${at}.${name}: en çok 4000 karakter`)
    out[name] = schema.type === 'number' ? Number(value) : schema.type === 'links' ? linksOf(`${at}.${name}`, value) : value
  }
  return { partial: entry.partial, props: out }
}

/** Tanımı kaynaklara göre denetler; kullanılan kaynak ve alanlarla sayfanın çalışma tanımını kurar. */
export function resolvePage(input: PageInput, module: { readonly id: string; readonly name: string }, choices: readonly SourceChoice[]): ResolvedPage {
  if (!KEBAB.test(input.id) || input.id.length > 40) throw new PlanError(`"${input.id}": sayfa kodu küçük harf ve tire olmalı (örnek: overview)`)
  if (!input.title.trim()) throw new PlanError('sayfa adı boş olamaz')
  checkLabel('sayfa adı', input.title)
  if (input.icon && !ICON.test(input.icon)) throw new PlanError(`"${input.icon}": simge biçimi uygun değil (örnek: ti ti-box)`)
  const used = new Map<string, Set<string>>()
  const joined = joinedSources(input.joins ?? [], choices)
  const sourceOf = (at: string, id: string): Pick<SourceChoice, 'id' | 'fields'> => {
    const join = joined.find((s) => s.id === id)
    const found = join ?? choices.find((s) => s.id === id)
    if (!found) throw new PlanError(`${at}: "${id}" kaynağı yok ya da bu modülden okunamaz (kullanılabilen: ${[...joined, ...choices].map((s) => s.id).join(', ') || 'yok'})`)
    if (!used.has(id)) {
      used.set(id, new Set())
      // Birleşimin tabloları blokta görünmese de okunur.
      for (const s of join ? [join.join.from, ...join.join.links.map((l) => l.source)] : []) sourceOf(at, s)
    }
    return found
  }
  const fieldOf = (at: string, source: string, name: string, kinds?: readonly PageField['kind'][]): PageField => {
    const choice = sourceOf(at, source)
    const allowed = choice.fields.filter((f) => !kinds || kinds.includes(f.kind))
    const found = allowed.find((f) => f.name === name)
    if (!found) throw new PlanError(`${at}: "${name}" burada kullanılamaz (${source}: ${allowed.map((f) => f.name).join(', ') || 'uygun alan yok'})`)
    used.get(source)!.add(name)
    if (found.source) sourceOf(at, found.source)
    return found
  }
  const whole = (at: string, value: number | undefined, max: number) => {
    if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > max)) throw new PlanError(`${at}: 1 ile ${max} arasında tam sayı olmalı`)
  }
  const oneOf = (at: string, value: string | undefined, allowed: readonly string[]) => {
    if (value !== undefined && !allowed.includes(value)) throw new PlanError(`${at}: ${allowed.join(', ')} değerlerinden biri olmalı`)
  }
  const filters = new Set<string>()
  const names = new Set<string>()
  const code: PageCode[] = []
  const block = ({ css, js, ...b }: PageBlockInput, at: string): PageBlock => {
    if (b.name !== undefined) {
      if (!KEBAB.test(b.name) || b.name.length > 40) throw new PlanError(`${at}.name: "${b.name}" küçük harf, rakam ve tire olmalı (örnek: satis-ozeti)`)
      if (names.has(b.name)) throw new PlanError(`${at}.name: "${b.name}" adı sayfada iki kez kullanılmış`)
      names.add(b.name)
    }
    for (const [k, v] of Object.entries(b.style ?? {})) {
      const allowed = Object.hasOwn(PAGE_STYLES, k) ? (PAGE_STYLES[k as keyof typeof PAGE_STYLES] as readonly string[]) : undefined
      if (!allowed) throw new PlanError(`${at}.style: "${k}" ayarı yok (${Object.keys(PAGE_STYLES).join(', ')})`)
      oneOf(`${at}.style.${k}`, v, allowed)
    }
    if (css?.trim() || js?.trim()) {
      if (!b.name) throw new PlanError(`${at}: CSS ya da JS yazılan öğeye ad verin`)
      if (css) checkCss(`${b.name} CSS`, css)
      if (js) checkJs(`${b.name} JS`, js)
      code.push({ name: b.name, ...(css?.trim() ? { css } : {}), ...(js?.trim() ? { js } : {}) })
    }
    return shape(b as PageBlockInput, at)
  }
  const shape = (b: PageBlockInput, at: string): PageBlock => {
    whole(`${at}.span`, b.span, 4)
    if (b.type === 'section') {
      checkLabel(`${at}.title`, b.title)
      whole(`${at}.columns`, b.columns, 4)
      oneOf(`${at}.look`, b.look, SECTION_LOOKS)
      return { ...b, blocks: b.blocks.map((x, i) => block(x, `${at}.blocks[${i}]`)) }
    }
    if (b.type === 'static') return { ...b, ...staticProps(at, b.block, b.props) }
    if (b.type === 'form-field') {
      checkLabel(`${at}.label`, b.label)
      fieldOf(at, b.source, b.field)
      const key = `${b.source} ${b.field}`
      if (filters.has(key)) throw new PlanError(`${at}: bu alanın süzgeci sayfada zaten var`)
      filters.add(key)
      return b
    }
    checkLabel(`${at}.title`, b.title)
    sourceOf(at, b.source)
    for (const c of b.where ?? []) {
      if (!CONDITIONS.includes(c.is)) throw new PlanError(`${at}: koşul "${c.is}" bilinmiyor (${CONDITIONS.join(', ')})`)
      const f = fieldOf(at, b.source, c.field, CONDITION_KINDS[c.is] ? [CONDITION_KINDS[c.is]!] : undefined)
      if (c.is === 'within' && !/^[1-9]\d{0,3}$/.test(c.values?.[0] ?? '')) throw new PlanError(`${at}: "${c.field}" koşuluna gün sayısı yazın`)
      if (['gte', 'lte'].includes(c.is) && !/^-?\d{1,15}(\.\d{1,4})?$/.test(c.values?.[0] ?? '')) throw new PlanError(`${at}: "${c.field}" koşuluna sayı yazın (ondalık ayracı nokta)`)
      if (['in', 'not-in'].includes(c.is)) {
        if (!c.values?.length) throw new PlanError(`${at}: "${c.field}" koşuluna değer seçin`)
        const wrong = f.options && c.values.find((v) => !Object.hasOwn(f.options!, v))
        if (wrong !== undefined) throw new PlanError(`${at}: "${wrong}" ${c.field} seçeneklerinde yok`)
      }
    }
    if (b.type === 'data-table') {
      if (!b.columns.length) throw new PlanError(`${at}: tabloya en az bir kolon seçin`)
      if (new Set(b.columns).size !== b.columns.length) throw new PlanError(`${at}: aynı kolon iki kez seçilmiş`)
      for (const name of b.columns) fieldOf(at, b.source, name)
      if (b.sort) fieldOf(at, b.source, b.sort.replace(/^-/, ''))
      whole(`${at}.limit`, b.limit, 100)
      return b
    }
    if (b.type === 'summary') {
      if (!b.groups.length || b.groups.length > 3) throw new PlanError(`${at}: özet için bir ile üç arasında grup alanı seçin`)
      if (new Set(b.groups).size !== b.groups.length) throw new PlanError(`${at}: aynı grup iki kez seçilmiş`)
      if (!b.values.length || b.values.length > 8) throw new PlanError(`${at}: özete bir ile sekiz arasında hesap ekleyin`)
      for (const name of b.groups) fieldOf(at, b.source, name)
      for (const v of b.values) {
        if (v.field) fieldOf(at, b.source, v.field, ['number'])
        oneOf(`${at}.calc`, v.calc, ['avg', 'min', 'max'])
        if (v.calc && !v.field) throw new PlanError(`${at}.calc: önce hesaplanacak sayı alanını seçin`)
      }
      oneOf(`${at}.period`, b.period, ['day', 'week', 'quarter', 'year'])
      whole(`${at}.limit`, b.limit, 400)
      return b
    }
    if (b.type === 'calendar') {
      fieldOf(at, b.source, b.date, ['date'])
      fieldOf(at, b.source, b.main)
      return b
    }
    if (b.type === 'records') {
      for (const name of [b.main, b.detail, b.badge, b.sort?.replace(/^-/, '')]) if (name) fieldOf(at, b.source, name)
      if (!b.main) throw new PlanError(`${at}: başlık alanını seçin`)
      if (b.date) fieldOf(at, b.source, b.date, ['date'])
      oneOf(`${at}.look`, b.look, ['cards', 'timeline'])
      whole(`${at}.limit`, b.limit, 100)
      return b
    }
    if (b.measure) fieldOf(at, b.source, b.measure, ['number'])
    if (b.type === 'progress') {
      if (!b.where?.length) throw new PlanError(`${at}: tamamlanmış sayılan kayıtlar için koşul ekleyin`)
      oneOf(`${at}.color`, b.color, PROGRESS_COLORS)
      return b
    }
    if (b.type === 'board') {
      fieldOf(at, b.source, b.group, ['enum'])
      fieldOf(at, b.source, b.main)
      if (b.detail) fieldOf(at, b.source, b.detail)
      whole(`${at}.limit`, b.limit, 100)
      return b
    }
    if (b.type === 'chart') {
      const group = fieldOf(at, b.source, b.group)
      oneOf(`${at}.look`, b.look, Object.keys(CHART_LOOKS))
      oneOf(`${at}.period`, b.period, ['day', 'week', 'quarter', 'year'])
      oneOf(`${at}.size`, b.size, ['small', 'large'])
      oneOf(`${at}.calc`, b.calc, ['avg', 'min', 'max'])
      if (b.calc && !b.measure) throw new PlanError(`${at}.calc: önce hesaplanacak sayı alanını seçin`)
      if (b.split) fieldOf(at, b.source, b.split)
      if (b.split === b.group) throw new PlanError(`${at}: kırılım gruplanan alanla aynı olamaz`)
      if (b.against) fieldOf(at, b.source, b.against, ['number'])
      if (b.target !== undefined && !(Number.isFinite(b.target) && b.target > 0)) throw new PlanError(`${at}.target: sıfırdan büyük sayı olmalı`)
      const look: { readonly label: string; readonly needs?: readonly string[] } = CHART_LOOKS[b.look ?? 'bar']
      const needs = new Set(look.needs)
      const name = look.label.toLocaleLowerCase('tr-TR')
      if (needs.has('date') && group.kind !== 'date') throw new PlanError(`${at}: ${name} grafiği tarih alanıyla gruplanır`)
      if (needs.has('split') && !b.split) throw new PlanError(`${at}: ${name} grafiği için kırılım alanı seçin`)
      if (needs.has('single') && b.split) throw new PlanError(`${at}: ${name} grafiğinde kırılım kullanılamaz`)
      if (needs.has('measure') && !b.measure) throw new PlanError(`${at}: ${name} grafiği için sayı alanı seçin`)
      if (needs.has('against') && !b.against) throw new PlanError(`${at}: ${name} grafiğinin dikey ekseni için sayı alanı seçin`)
      if (needs.has('target') && b.target === undefined) throw new PlanError(`${at}: ${name} grafiği için hedef yazın`)
      whole(`${at}.limit`, b.limit, 400)
      return b
    }
    oneOf(`${at}.calc`, b.calc, ['avg', 'min', 'max'])
    if (b.icon && !ICON.test(b.icon)) throw new PlanError(`${at}.icon: simge biçimi uygun değil (örnek: ti ti-box)`)
    if (b.color && !(STAT_COLORS as readonly string[]).includes(b.color)) throw new PlanError(`${at}.color: ${STAT_COLORS.join(', ')} değerlerinden biri olmalı`)
    return b
  }
  const blocks = input.blocks.map((b, i) => block(b, `blocks[${i}]`))
  const sources = choices.filter((s) => used.has(s.id))
  const queries = joined.filter((s) => used.has(s.id))
  const scope = `${module.id}.${input.id}`
  const css = scopedCss(scope, code)
  const js = code.some((x) => x.js) ? pageModule(code) : ''
  const url = (type: string, text: string) => `/addon-assets/${module.id}/pages/${input.id}.${type}?v=${stamp(text)}`
  return {
    input,
    css,
    js,
    icon: input.icon || 'ti ti-layout-dashboard',
    sources,
    page: {
      id: input.id,
      title: input.title.trim(),
      module: module.name,
      sources: Object.fromEntries(
        [...sources, ...queries].map((s): [string, PageSource] => [
          s.id,
          { label: s.label, ...(s.href ? { href: s.href } : {}), labels: s.labels, fields: s.fields.filter((f) => used.get(s.id)!.has(f.name)) },
        ])
      ),
      ...(queries.length ? { joins: Object.fromEntries(queries.map((s): [string, PageJoin] => [s.id, s.join])) } : {}),
      ...(css || js ? { code: { scope, ...(css ? { css: url('css', css) } : {}), ...(js ? { js: url('js', js) } : {}) } } : {}),
      blocks,
    },
  }
}
