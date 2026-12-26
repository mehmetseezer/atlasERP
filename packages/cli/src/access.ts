/**
 * Modüller arası erişim (Modül Kitapçığı 01 · Bağımlılık haritası, kural 1-7). Tanımdaki bağlantılar hedef
 * modülün contracts/ dosyalarına göre denetlenir ve üretilecek ifadelere çevrilir:
 *
 * - lookups: bağlı kaydın alanı (kayıt sorgusuyla okunur, saklanmaz)
 * - transitions[].call: düğme başka modülün komutunu çalıştırır (aynı transaction)
 * - transitions[].approval: düğme önce base onay motoruna sorar
 * - listens: başka modülün olayı kaydı günceller ya da yeni kayıt açar
 * - panels: bu kayıtlar başka modülün ekranında panel olur; panelSlot bu kaydın ekranını panellere açar
 *
 * Tabloya erişim yoktur; bağımlılığın yönü ve döngü generators/entity.ts içinde denetlenir.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { leavesOf, readContracts, type Contracts, type Leaf, type Member, type Shape } from './contracts.ts'
import { checkLabel, FieldSpecError, openFields, refuseGuarded, refuseSecret, valueProblem, type Field } from './fields.ts'
import type { Lines } from './lines.ts'
import type { ApprovalInput, Machine } from './machine.ts'
import { KEBAB, q } from './naming.ts'
import type { Relation } from './relations.ts'

// --- Tanım biçimi -----------------------------------------------------------------------------

/** Bağlı kaydın gösterilecek alanı: { field: 'partnerId', source: 'taxNumber' } */
export interface LookupInput {
  readonly field: string
  readonly source: string
  readonly label?: string
}
/** Olay dinleyicisi. `set` değerleri: `$yol` olayın alanı, öbür metinler sabit. */
export interface ListenInput {
  readonly id: string
  readonly event: string
  readonly action: 'update' | 'create'
  /** Yalnızca bu değerleri taşıyan olay işlenir */
  readonly when?: ReadonlyArray<{ readonly path: string; readonly equals: string }>
  /** update: olayın hangi alanı kaydın hangi alanına eşitse */
  readonly match?: { readonly path: string; readonly field: string }
  readonly set?: Readonly<Record<string, string>>
  readonly transition?: string
}
/** Başka modülün ekranında panel: `field` alanı yuvanın `input` değerine eşit kayıtlar listelenir. */
export interface PanelInput {
  readonly slot: string
  readonly input: string
  readonly field: string
  readonly title?: string
}
export interface AccessInput {
  readonly lookups?: readonly LookupInput[]
  readonly listens?: readonly ListenInput[]
  readonly panelSlot?: boolean
  readonly panels?: readonly PanelInput[]
}

// --- Çözülmüş biçim ---------------------------------------------------------------------------

export interface Lookup {
  readonly field: Field
  readonly relation: Relation
  readonly source: Leaf
  readonly label: string
}
export interface Approval {
  readonly transition: string
  /** base onay kuralındaki belge türü: servis.order-confirm */
  readonly documentType: string
  readonly amount?: string
  readonly currency: string
}
export interface Call {
  readonly transition: string
  readonly module: string
  readonly const: string
  readonly command: string
  /** Komut girdisini kuran TS ifadesi; `record` ve `today` değişkenlerini kullanır */
  readonly expression: string
  readonly usesToday: boolean
  readonly result?: Field
  /** Sonuç alanı doluysa çalışmaz */
  readonly once: boolean
  /** Komut girdisi → değerin geldiği alanın ekrandaki adı */
  readonly labels: ReadonlyArray<readonly [string, string]>
}
export interface Listener {
  readonly id: string
  readonly module: string
  readonly const: string
  readonly event: string
  readonly parser?: string
  readonly action: 'update' | 'create'
  /** `e` olay yüküdür */
  readonly when: readonly string[]
  readonly match?: { readonly expression: string; readonly column: string; readonly optional: boolean }
  /** update'te kolon, create'te alan adı → ifade; create'te isteğe bağlı değer koşullu yazılır */
  readonly set: ReadonlyArray<{ readonly key: string; readonly expression: string; readonly conditional: boolean }>
  readonly transition?: string
}
export interface Panel {
  readonly id: string
  readonly module: string
  readonly const: string
  readonly input: string
  readonly field: Field
  readonly title: string
}
export interface Access {
  readonly lookups: readonly Lookup[]
  readonly approvals: readonly Approval[]
  readonly calls: readonly Call[]
  readonly listeners: readonly Listener[]
  readonly panelSlot: boolean
  readonly panels: readonly Panel[]
}

export const NO_ACCESS: Access = { lookups: [], approvals: [], calls: [], listeners: [], panelSlot: false, panels: [] }

// --- İfadeler ---------------------------------------------------------------------------------

type SourceKind = 'string' | 'number' | 'boolean' | 'enum'
interface Source {
  readonly code: string
  readonly kind: SourceKind
  readonly values?: readonly string[]
  readonly optional: boolean
}

const fieldSource = (code: string, f: Field): Source => ({
  code,
  kind: f.type === 'bool' ? 'boolean' : f.type === 'int' ? 'number' : f.type === 'select' ? 'enum' : 'string',
  ...(f.options ? { values: f.options.map((o) => o.value) } : {}),
  optional: !f.required && f.type !== 'bool' && f.type !== 'number',
})

/** Sabit değerin hedef türündeki TS karşılığı; uygun değilse neden. */
function constant(shape: Shape, value: string): { code: string } | { problem: string } {
  if (shape.kind === 'string') return { code: q(value) }
  if (shape.kind === 'number') return /^-?\d+$/.test(value) ? { code: value } : { problem: 'tam sayı' }
  if (shape.kind === 'boolean') return /^(true|false)$/.test(value) ? { code: value } : { problem: 'true ya da false' }
  if (shape.kind === 'enum') return shape.values.includes(value) ? { code: `${q(value)} as const` } : { problem: shape.values.join(', ') }
  return { problem: 'builder bu türü dolduramaz' }
}

/** Kaynağın hedef türe dönüşümü; dönüşemiyorsa undefined. */
function convert(source: Source, shape: Shape): string | undefined {
  if (shape.kind === 'string') return source.kind === 'string' || source.kind === 'enum' ? source.code : source.kind === 'number' ? `String(${source.code})` : undefined
  if (shape.kind === 'number' || shape.kind === 'boolean') return source.kind === shape.kind ? source.code : undefined
  if (shape.kind === 'enum') return source.kind === 'enum' && source.values!.every((v) => shape.values.includes(v)) ? source.code : undefined
  return undefined
}

const KIND_NAMES: Record<Shape['kind'], string> = {
  string: 'metin',
  number: 'sayı',
  boolean: 'evet/hayır',
  enum: 'seçenek',
  object: 'nesne',
  array: 'liste',
  unknown: 'builder’ın dolduramadığı bir tür',
}
const shapeName = (s: Shape) => (s.kind === 'enum' ? s.values.join(' | ') : KIND_NAMES[s.kind])

/** Komut girdisi nesnesini hedef türün yapısından kurar. */
function buildInput(o: {
  readonly at: string
  readonly shape: Shape
  readonly input: Readonly<Record<string, string>>
  readonly record: ReadonlyMap<string, Source>
  readonly line: ReadonlyMap<string, Source> | undefined
}): { code: string; usesToday: boolean } {
  const paths = Object.keys(o.input).filter((p) => o.input[p] !== '')
  const used = new Set<string>()
  let usesToday = false
  const resolve = (path: string, inList: boolean): Source | string => {
    const raw = o.input[path]!
    if (!raw.startsWith('$')) return raw
    const name = raw.slice(1)
    if (name === 'today') {
      usesToday = true
      return { code: 'today', kind: 'string', optional: false }
    }
    if (name.startsWith('line.')) {
      if (!inList) throw new FieldSpecError(`${o.at}: "${path}" bir liste içinde değil; satır alanı (${raw}) kullanılamaz`)
      const source = o.line?.get(name.slice(5))
      if (!source) throw new FieldSpecError(`${o.at}: satırda "${name.slice(5)}" alanı yok`)
      return source
    }
    const source = o.record.get(name)
    if (!source) throw new FieldSpecError(`${o.at}: kayıtta "${name}" alanı yok`)
    return source
  }
  const leaf = (path: string, shape: Shape, required: boolean, inList: boolean): { code: string; test?: string } => {
    used.add(path)
    const source = resolve(path, inList)
    if (typeof source === 'string') {
      const c = constant(shape, source)
      if ('problem' in c) throw new FieldSpecError(`${o.at}: "${path}" için "${source}" uygun değil (${c.problem})`)
      return c
    }
    const code = convert(source, shape)
    if (code === undefined) throw new FieldSpecError(`${o.at}: "${path}" ${shapeName(shape)} ister; ${o.input[path]} bu türde değil`)
    if (!source.optional) return { code }
    if (required) throw new FieldSpecError(`${o.at}: "${path}" zorunlu; isteğe bağlı ${o.input[path]} alanından alınamaz`)
    return { code, test: source.kind === 'number' ? `${source.code} !== null` : source.code }
  }
  const under = (path: string) => paths.some((p) => p === path || p.startsWith(`${path}.`) || p.startsWith(`${path}[]`))
  const missing = (path: string, shape: Shape) =>
    new FieldSpecError(`${o.at}: zorunlu "${path}" girdisi verilmemiş (${shapeName(shape)})`)
  const object = (members: readonly Member[], prefix: string, inList: boolean): string => {
    const parts = members.flatMap((m) => {
      const path = prefix ? `${prefix}.${m.name}` : m.name
      if (!under(path)) {
        if (m.optional) return []
        if (m.nullable) return [`${m.name}: null`]
        // Satırsız kayıttan açılan satırlı belge boş satırla başlar; satır isteyen komut bunu kendisi reddeder.
        if (m.shape.kind === 'array' && m.shape.item.kind === 'object' && !o.line) return [`${m.name}: []`]
        throw missing(m.shape.kind === 'object' ? `${path}.…` : m.shape.kind === 'array' ? `${path}[]` : path, m.shape)
      }
      if (m.shape.kind === 'object') return [`${m.name}: ${object(m.shape.members, path, inList)}`]
      if (m.shape.kind === 'array') return [`${m.name}: ${list(m.shape.item, `${path}[]`, inList)}`]
      const { code, test } = leaf(path, m.shape, !m.optional && !m.nullable, inList)
      if (!test) return [code === m.name ? code : `${m.name}: ${code}`]
      return [m.optional ? `...(${test} ? { ${m.name}: ${code} } : {})` : `${m.name}: ${test} ? ${code} : null`]
    })
    return `{ ${parts.join(', ')} }`
  }
  const list = (item: Shape, path: string, inList: boolean): string => {
    const raw = o.input[path]
    // Tek değerli liste: sabitler virgülle ayrılır, kaydın alanı tek öğe olur (roles[]: "prospect").
    if (raw !== undefined && !raw.startsWith('$line.') && item.kind !== 'object' && item.kind !== 'array') {
      if (raw.startsWith('$')) return `[${leaf(path, item, true, inList).code}]`
      used.add(path)
      const values = raw.split(',').map((v) => v.trim()).filter(Boolean).map((v) => constant(item, v))
      const bad = values.find((v) => 'problem' in v)
      if (bad) throw new FieldSpecError(`${o.at}: "${path}" için "${raw}" uygun değil (${bad.problem})`)
      return `[${values.map((v) => ('code' in v ? v.code : '')).join(', ')}]`
    }
    if (!o.line) throw new FieldSpecError(`${o.at}: "${path}" listesi yalnızca satırlı belgenin satırlarından doldurulur`)
    if (inList || item.kind === 'array') throw new FieldSpecError(`${o.at}: "${path}" iç içe liste; builder dolduramaz`)
    const body = item.kind === 'object' ? `(${object(item.members, path, true)})` : leaf(path, item, true, true).code
    return `record.lines.map((line) => ${body})`
  }
  if (o.shape.kind !== 'object') throw new FieldSpecError(`${o.at}: komutun girdisi okunamadı; bu çağrı elle yazılmalı`)
  const code = object(o.shape.members, '', false)
  const unknown = paths.find((p) => !used.has(p))
  if (unknown) throw new FieldSpecError(`${o.at}: komutta "${unknown}" girdisi yok`)
  return { code, usesToday }
}

/** Olay alanının okunması: e.source?.id */
function payloadCode(shape: Shape, path: string): string {
  let code = 'e'
  let current: Shape = shape
  let loose = false
  for (const name of path.split('.')) {
    const m = current.kind === 'object' ? current.members.find((x) => x.name === name) : undefined
    code += `${loose ? '?' : ''}.${name}`
    loose = !!m && (m.optional || m.nullable)
    current = m?.shape ?? { kind: 'unknown' }
  }
  return code
}

/** Olay değerinin kayıt alanına dönüşümü; dönüşemiyorsa undefined. */
function toField(source: Source, f: Field): string | undefined {
  const shape: Shape =
    f.type === 'bool' ? { kind: 'boolean' } : f.type === 'int' ? { kind: 'number' } : f.type === 'select' ? { kind: 'enum', values: f.options!.map((o) => o.value) } : { kind: 'string' }
  const code = convert(source, shape)
  if (code === undefined) return undefined
  // Olay zaman damgası taşıyabilir; tarih alanı gün saklar.
  if (f.type === 'date') return source.optional ? `${code}?.slice(0, 10)` : `${code}.slice(0, 10)`
  return source.kind === 'number' && f.type !== 'int' && source.optional ? `(${source.code} == null ? undefined : ${code})` : code
}

// --- Çözümleme --------------------------------------------------------------------------------

export interface AccessTarget {
  readonly moduleId: string
  readonly addonsDir: string
  readonly name: string
  readonly label: string
  readonly pluralLabel: string
  readonly fields: readonly Field[]
  readonly relations: Readonly<Record<string, Relation>>
  readonly machine?: Machine
  readonly lines?: Lines
}

export function resolveAccess(input: AccessInput, t: AccessTarget): Access {
  const cache = new Map<string, Contracts>()
  const contractsOf = (at: string, name: string): { module: string; contracts: Contracts } => {
    const module = name.split('.')[0]!
    const dir = join(t.addonsDir, module)
    if (!/^[a-z][a-z0-9_-]*$/.test(module) || !existsSync(join(dir, 'module.json')))
      throw new FieldSpecError(`${at}: "${module}" modülü bulunamadı`)
    const contracts = cache.get(module) ?? readContracts(dir)
    cache.set(module, contracts)
    return { module, contracts }
  }
  const fieldOf = (at: string, name: string) => {
    const f = t.fields.find((x) => x.name === name)
    if (!f) throw new FieldSpecError(`${at}: "${name}" alanı yok`)
    return f
  }

  const lookups = (input.lookups ?? []).map((l): Lookup => {
    const at = `bağlı bilgi "${l.field}.${l.source}"`
    checkLabel(at, l.label)
    const field = fieldOf(at, l.field)
    refuseGuarded(at, field)
    const relation = t.relations[l.field]
    if (!relation) throw new FieldSpecError(`${at}: "${l.field}" kayıt bağlantısı değil`)
    if (!relation.getQuery) throw new FieldSpecError(`${at}: ${relation.key} için kimlikle çalışan kayıt sorgusu yok`)
    const source = relation.readable.find((x) => x.path === l.source)
    if (!source) throw new FieldSpecError(`${at}: ${relation.key} kaydında okunabilen "${l.source}" alanı yok`)
    return { field, relation, source, label: l.label?.trim() || l.source }
  })
  assertUnique('bağlı bilgi', (input.lookups ?? []).map((l) => `${l.field}.${l.source}`))

  const record = new Map<string, Source>([
    ['id', { code: 'record.id', kind: 'string', optional: false }],
    ...t.fields.map((f) => [f.name, fieldSource(`record.${f.name}`, f)] as const),
    ...(t.lines?.totals ?? []).map((x) => [x.name, { code: `record.${x.name}`, kind: 'string', optional: false }] as const),
  ])
  const line = t.lines
    ? new Map<string, Source>([
        ['id', { code: 'line.id', kind: 'string', optional: false }],
        ['sequence', { code: 'line.sequence', kind: 'number', optional: false }],
        ...t.lines.fields.map((f) => [f.name, fieldSource(`line.${f.name}`, f)] as const),
        ...(t.lines.amount ? [['amount', { code: 'line.amount', kind: 'string', optional: false }] as const] : []),
      ])
    : undefined

  const steps = t.machine?.transitions ?? []
  const approvals = steps.flatMap((s): Approval[] => {
    if (!s.approval) return []
    const at = `"${s.id}" onayı`
    const { amount, currency = 'TRY' } = s.approval
    const money = [...openFields(t.fields).filter((f) => f.type === 'money').map((f) => f.name), ...(t.lines?.totals ?? []).filter((x) => x.type === 'money').map((x) => x.name)]
    if (amount !== undefined && !money.includes(amount))
      throw new FieldSpecError(`${at}: "${amount}" bir tutar alanı ya da tutar toplamı değil`)
    if (!/^[A-Z]{3}$/.test(currency)) throw new FieldSpecError(`${at}: para birimi üç büyük harf olmalı (örnek: TRY)`)
    return [{ transition: s.id, documentType: `${t.moduleId}.${t.name}-${s.id}`, ...(amount ? { amount } : {}), currency }]
  })
  if (approvals.length && !/^[a-z][a-z0-9-]*$/.test(t.moduleId))
    throw new FieldSpecError(`onay: "${t.moduleId}" modül kimliği onay kurallarının belge türü biçimine uymuyor`)

  const calls = steps.flatMap((s): Call[] => {
    if (!s.call) return []
    const at = `"${s.id}" düğmesinin komutu`
    for (const raw of Object.values(s.call.input)) refuseGuarded(at, t.fields.find((f) => raw === `$${f.name}`))
    const { module, contracts } = contractsOf(at, s.call.command)
    const command = contracts.commands.find((c) => c.name === s.call!.command)
    if (!command) throw new FieldSpecError(`${at}: ${module} modülünün contracts klasöründe "${s.call.command}" komutu yok`)
    // Düğmenin dolu olmasını istediği alan komuta zorunlu değer olarak verilebilir.
    const filled = new Map(record)
    for (const name of [...(s.requireFields ?? []), ...(s.ask ?? []).flatMap((a) => (a.required ? [a.field] : []))]) {
      const source = record.get(name)
      if (source?.optional) filled.set(name, { ...source, code: `${source.code}!`, optional: false })
    }
    const { code, usesToday } = buildInput({ at, shape: command.input, input: s.call.input, record: filled, line })
    let result: Field | undefined
    if (s.call.result) {
      result = fieldOf(at, s.call.result)
      if (!['text', 'relation'].includes(result.type) || result.required)
        throw new FieldSpecError(`${at}: sonuç isteğe bağlı bir metin ya da kayıt bağlantısı alanına yazılır`)
      const id = command.output.kind === 'object' ? command.output.members.find((m) => m.name === 'id') : undefined
      if (id?.shape.kind !== 'string' || id.optional || id.nullable)
        throw new FieldSpecError(`${at}: ${command.const} komutu oluşan kaydın kimliğini (id) döndürmüyor`)
    }
    if (s.call.once && !result) throw new FieldSpecError(`${at}: "doluysa çalışma" için sonucun yazılacağı alan seçilmeli`)
    const labels = Object.entries(s.call.input).flatMap(([path, raw]): Array<readonly [string, string]> => {
      const [fields, name] = raw.startsWith('$line.') ? [t.lines?.fields, raw.slice(6)] : [t.fields, raw.slice(1)]
      const f = raw.startsWith('$') ? fields?.find((x) => x.name === name) : undefined
      return f ? [[path, raw.startsWith('$line.') ? `Satır: ${f.label}` : f.label]] : []
    })
    return [{ transition: s.id, once: s.call.once === true, labels, module, const: command.const, command: command.name, expression: code, usesToday, ...(result ? { result } : {}) }]
  })

  const listeners = (input.listens ?? []).map((l): Listener => {
    const at = `olay dinleyicisi "${l.id}"`
    if (!KEBAB.test(l.id)) throw new FieldSpecError(`${at}: ad küçük harf ve tire olmalı (örnek: invoice-posted)`)
    const { module, contracts } = contractsOf(at, l.event)
    const event = contracts.events.find((e) => e.name === l.event)
    if (!event) throw new FieldSpecError(`${at}: ${module} modülü "${l.event}" olayını yayımlamıyor`)
    if (l.action !== 'update' && l.action !== 'create') throw new FieldSpecError(`${at}: işlem update ya da create olmalı`)
    const leaves = leavesOf(event.payload, { arrays: false })
    const payload = (path: string): Source & { leaf: Leaf } => {
      const leaf = leaves.find((x) => x.path === path)
      if (!leaf || leaf.shape.kind === 'unknown') throw new FieldSpecError(`${at}: olayda okunabilen "${path}" alanı yok`)
      return {
        leaf,
        code: payloadCode(event.payload, path),
        kind: leaf.shape.kind as SourceKind,
        ...(leaf.shape.kind === 'enum' ? { values: leaf.shape.values } : {}),
        optional: !leaf.required,
      }
    }
    const when = (l.when ?? []).map(({ path, equals }) => {
      const source = payload(path)
      const c = constant(source.leaf.shape, equals)
      if ('problem' in c) throw new FieldSpecError(`${at}: "${path}" koşulu için "${equals}" uygun değil (${c.problem})`)
      return `${source.code} === ${c.code.replace(/ as const$/, '')}`
    })

    const create = l.action === 'create'
    let match: Listener['match']
    if (create) {
      if (l.match || l.transition) throw new FieldSpecError(`${at}: yeni kayıt açan dinleyicide eşleşme ve düğme verilmez`)
      if (t.lines && !t.machine) throw new FieldSpecError(`${at}: durumsuz satırlı belge satırsız açılamaz; olaydan üretilemez`)
    } else {
      if (!l.match) throw new FieldSpecError(`${at}: hangi kaydın güncelleneceği verilmemiş (match)`)
      const source = payload(l.match.path)
      const f = l.match.field === 'id' ? undefined : fieldOf(at, l.match.field)
      if (source.kind !== 'string' || (f && !['text', 'code', 'number', 'relation'].includes(f.type)))
        throw new FieldSpecError(`${at}: eşleşme metin değerler arasında kurulur (${l.match.path} = ${l.match.field})`)
      match = { expression: source.code, column: f?.column ?? 'id', optional: source.optional }
      if (!l.transition && !Object.keys(l.set ?? {}).length)
        throw new FieldSpecError(`${at}: yapılacak iş yok; alan değeri ya da düğme verin`)
    }
    const set = Object.entries(l.set ?? {}).map(([name, raw]) => {
      const f = fieldOf(at, name)
      refuseSecret(at, f)
      if (f.type === 'number' || (f.type === 'code' && !create))
        throw new FieldSpecError(`${at}: "${name}" olayla değiştirilemez`)
      if (create && f.readOnly) throw new FieldSpecError(`${at}: salt okunur "${name}" alanı yeni kayıtta verilemez`)
      let code: string
      let optional = false
      if (raw.startsWith('$')) {
        const source = payload(raw.slice(1))
        const converted = toField(source, f)
        if (converted === undefined) throw new FieldSpecError(`${at}: "${name}" alanı ${raw} değerini alamaz (tür uymuyor)`)
        if (source.optional && f.required) throw new FieldSpecError(`${at}: zorunlu "${name}" alanı isteğe bağlı ${raw} değerinden alınamaz`)
        code = converted
        optional = source.optional
      } else {
        const problem = f.type === 'relation' ? 'kayıt bağlantısına sabit değer verilmez' : valueProblem(f, raw)
        if (problem) throw new FieldSpecError(`${at}: "${name}" için "${raw}" uygun değil (${problem})`)
        code = f.type === 'bool' || f.type === 'int' ? raw : q(raw)
      }
      if (create) return { key: name, expression: code, conditional: optional }
      const value = f.type === 'bool' ? `${code} ? 1 : 0` : optional ? `${code} ?? ${f.type === 'text' || f.type === 'textarea' ? "''" : 'null'}` : code
      return { key: f.column, expression: value, conditional: false }
    })
    if (create) {
      const missing = t.fields.find((f) => f.required && !['number', 'bool'].includes(f.type) && !(l.set && f.name in l.set))
      if (missing) throw new FieldSpecError(`${at}: yeni kaydın zorunlu "${missing.name}" alanı verilmemiş`)
    }
    if (l.transition) {
      const step = steps.find((s) => s.id === l.transition)
      if (!step) throw new FieldSpecError(`${at}: "${l.transition}" düğmesi yok`)
      if (step.when?.length) throw new FieldSpecError(`${at}: koşullu "${step.id}" düğmesi olayla çalıştırılamaz`)
      if (step.approval) throw new FieldSpecError(`${at}: onaya giden "${step.id}" düğmesi olayla çalıştırılamaz`)
    }
    return {
      id: l.id,
      module,
      const: event.const,
      event: event.name,
      ...(event.parser ? { parser: event.parser } : {}),
      action: l.action,
      when,
      ...(match ? { match } : {}),
      set,
      ...(l.transition ? { transition: l.transition } : {}),
    }
  })
  assertUnique('olay dinleyicisi', listeners.map((l) => l.id))

  const panels = (input.panels ?? []).map((p): Panel => {
    const at = `panel "${p.slot}"`
    checkLabel(at, p.title)
    const { module, contracts } = contractsOf(at, p.slot)
    if (p.slot === `${t.moduleId}.${t.name}-panel`) throw new FieldSpecError(`${at}: kayıt kendi ekranına panel eklemez`)
    const slot = contracts.slots.find((s) => s.name === p.slot)
    if (!slot) throw new FieldSpecError(`${at}: ${module} modülünde bu panel yuvası yok`)
    const value = leavesOf(slot.input, { arrays: false }).find((x) => x.path === p.input)
    if (value?.shape.kind !== 'string') throw new FieldSpecError(`${at}: yuvanın metin türünde "${p.input}" değeri yok`)
    const field = fieldOf(at, p.field)
    if (!['text', 'code', 'relation'].includes(field.type))
      throw new FieldSpecError(`${at}: "${p.field}" metin ya da kayıt bağlantısı olmalı`)
    const id = `${t.name}-${p.slot.slice(module.length + 1)}`
    return { id, module, const: slot.const, input: p.input, field, title: p.title?.trim() || t.pluralLabel }
  })
  assertUnique('panel', panels.map((p) => `${p.module}.${p.id}`))

  return { lookups, approvals, calls, listeners, panelSlot: input.panelSlot === true, panels }
}

function assertUnique(what: string, names: readonly string[]): void {
  const twice = names.find((n, i) => names.indexOf(n) !== i)
  if (twice) throw new FieldSpecError(`${what}: "${twice}" iki kez tanımlanmış`)
}

// --- Komut satırı biçimi ----------------------------------------------------------------------

const items = (spec: string) => spec.split(',').map((x) => x.trim()).filter(Boolean)

/** "confirm=amountTotal,post=total:USD,close": onaya giden düğme, tutar alanı ve para birimi */
export function parseApprovals(spec: string): Record<string, ApprovalInput> {
  return Object.fromEntries(
    items(spec).map((raw) => {
      const m = /^([^=:]+)(?:=([^:]+)(?::(.+))?)?$/.exec(raw)
      if (!m) throw new FieldSpecError(`onay "${raw}": düğme[=tutar alanı[:para birimi]] biçiminde olmalı`)
      return [m[1]!.trim(), { ...(m[2] ? { amount: m[2].trim() } : {}), ...(m[3] ? { currency: m[3].trim() } : {}) }]
    })
  )
}

/** "partnerId.taxNumber=Vergi no" */
export function parseLookups(spec: string): LookupInput[] {
  return items(spec).map((raw) => {
    const m = /^(\w+)\.([\w.]+)(?:=(.+))?$/.exec(raw)
    if (!m) throw new FieldSpecError(`bağlı bilgi "${raw}": bağlantı alanı.kaynak alan[=Etiket] biçiminde olmalı`)
    return { field: m[1]!, source: m[2]!, ...(m[3] ? { label: m[3].trim() } : {}) }
  })
}

/** "finance.invoice-panel:invoiceId=invoiceId=Servis kayıtları": yuva, yuvanın değeri, eşleşen alan, başlık */
export function parsePanels(spec: string): PanelInput[] {
  return items(spec).map((raw) => {
    const m = /^([^:=]+):([\w.]+)=(\w+)(?:=(.+))?$/.exec(raw)
    if (!m) throw new FieldSpecError(`panel "${raw}": yuva:değer=alan[=Başlık] biçiminde olmalı`)
    return { slot: m[1]!.trim(), input: m[2]!, field: m[3]!, ...(m[4] ? { title: m[4].trim() } : {}) }
  })
}

/** Yalnızca verilen bölümleri taşıyan tanım parçası. */
export const accessInput = (d: AccessInput): AccessInput => ({
  ...(d.lookups?.length ? { lookups: d.lookups } : {}),
  ...(d.listens?.length ? { listens: d.listens } : {}),
  ...(d.panelSlot ? { panelSlot: true } : {}),
  ...(d.panels?.length ? { panels: d.panels } : {}),
})

/** Kayıtlı veriyi kullanan bölümler sonradan kaldırılamaz: bekleyen onay ve üçüncü modüllerin panelleri. */
export function checkAccessChange(before: Access, after: Access): void {
  const gone = before.approvals.find((a) => !after.approvals.some((x) => x.transition === a.transition))
  if (gone)
    throw new FieldSpecError(
      `"${gone.transition}": onay sonradan kaldırılamaz (bekleyen talepler olabilir). Onaysız çalışması için ${gone.documentType} onay kuralını pasife alın`
    )
  if (before.panelSlot && !after.panelSlot)
    throw new FieldSpecError('panel yuvası sonradan kapatılamaz (başka modüller panel eklemiş olabilir)')
}

// --- Seçenekler (arayüz ve contracts:list) ----------------------------------------------------

export interface ContractLeaf {
  readonly path: string
  readonly required: boolean
  readonly kind: Shape['kind']
  readonly values?: readonly string[]
}
export interface ContractChoice {
  readonly name: string
  readonly module: string
  readonly inputs: readonly ContractLeaf[]
  /** Doluysa kullanılamaz; nedeni */
  readonly blocked?: string
  /** Komut oluşan kaydın kimliğini döndürüyor */
  readonly returnsId?: boolean
}
export interface ContractChoices {
  readonly commands: readonly ContractChoice[]
  readonly events: readonly ContractChoice[]
  readonly slots: readonly ContractChoice[]
}

export function moduleContracts(addonsDir: string, module: string): ContractChoices {
  const c = readContracts(join(addonsDir, module))
  const inputs = (shape: Shape, arrays: boolean): ContractLeaf[] =>
    leavesOf(shape, { arrays }).map((l) => ({
      path: l.path,
      required: l.required,
      kind: l.shape.kind,
      ...(l.shape.kind === 'enum' ? { values: l.shape.values } : {}),
    }))
  const usable = (list: ContractLeaf[]) => list.filter((l) => l.kind !== 'unknown')
  const byName = (a: ContractChoice, b: ContractChoice) => a.name.localeCompare(b.name)
  return {
    commands: c.commands
      .map((x) => {
        const all = inputs(x.input, true)
        const hard = x.input.kind !== 'object' ? '' : all.find((l) => l.required && (l.kind === 'unknown' || l.path.split('[]').length > 2))?.path
        return {
          name: x.name,
          module,
          inputs: usable(all),
          ...(hard === undefined ? {} : { blocked: `"${hard}" girdisini builder dolduramaz; elle yazılmalı` }),
          returnsId: x.output.kind === 'object' && x.output.members.some((m) => m.name === 'id' && m.shape.kind === 'string' && !m.optional && !m.nullable),
        }
      })
      .sort(byName),
    events: c.events.map((x) => ({ name: x.name, module, inputs: usable(inputs(x.payload, false)) })).sort(byName),
    slots: c.slots.map((x) => ({ name: x.name, module, inputs: usable(inputs(x.input, false)) })).sort(byName),
  }
}

