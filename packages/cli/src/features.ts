/**
 * Kaydın kendi yetenekleri: olay yayımlama, bildirim, hatırlatma, geçmiş, "kendi kayıtları" kuralı, pano,
 * takvim, bağlı kayda göre zorunlu alan, hesaplanan ölçü ve özel alanlar.
 *
 * Her bölüm isteğe bağlıdır; verilmeyen bölüm üretilen dosyaları değiştirmez. Tetikleyiciler (`on`):
 *
 *   create            kayıt açılınca
 *   <düğme>           düğme çalışınca (onaya giden düğmede onaydan sonra)
 *   change:<alan>     alanın değeri değişince (form, pano, düğme ya da olay)
 */
import { buildFields, checkLabel, FieldSpecError, isNumeric, isTextual, isUser, openFields, refuseGuarded, type Field, type FieldInput, type FieldType } from './fields.ts'
import type { Lines } from './lines.ts'
import type { Machine } from './machine.ts'
import { CAMEL, camel, column, KEBAB, pascal } from './naming.ts'
import type { Relation } from './relations.ts'
import type { Leaf } from './contracts.ts'

// --- Tanım biçimi -----------------------------------------------------------------------------

export interface PublishInput {
  /** kebab: opportunity-won → crm.opportunity-won.v1 */
  readonly event: string
  readonly on: string
  /** Kaydın kimliğine eklenen alanlar */
  readonly fields?: readonly string[]
}
export interface NotifyInput {
  readonly id: string
  readonly on: string
  /** Kullanıcı bağlantısı alanları; `on: change:<alan>` aynı alansa eski ve yeni kullanıcı bilgilendirilir */
  readonly to: readonly string[]
  readonly title: string
}
/** Her gün çalışan iş: tarihi `days` gün sonra olan kayıtları hatırlatır (0 aynı gün, 1 bir gün önce, -1 ertesi gün). */
export interface ReminderInput {
  readonly id: string
  readonly date: string
  readonly to: readonly string[]
  readonly title: string
  readonly days?: number
  /** Yalnızca bu durumlardaki kayıtlar; verilmezse hepsi */
  readonly states?: readonly string[]
}
export interface BoardInput {
  /** `status` ya da bu modüldeki bir kayda bağlantı alanı */
  readonly by: string
  /** Bağlantılı panoda sütunların sırası: bağlı kaydın alanı */
  readonly order?: string
  /** Sütun toplamı ve karttaki tutar */
  readonly amount?: string
  /** Kartta görünen alanlar */
  readonly fields?: readonly string[]
  /** Panoda görünen durumlar; verilmezse hepsi */
  readonly states?: readonly string[]
  /** Menüdeki adı */
  readonly label?: string
}
/** Bağlı kayıttaki evet/hayır alanı açıksa bu kaydın alanı zorunlu olur: { requiresRevenue: 'expectedRevenue' } */
export interface RequiredByInput {
  readonly field: string
  readonly rules: Readonly<Record<string, string>>
}
export const MEASURE_OPS = { times: '×', plus: '+', minus: '−' } as const
export type MeasureOp = keyof typeof MEASURE_OPS
export interface MeasureInput {
  readonly name: string
  readonly label?: string
  readonly left: string
  readonly right: string
  /** Sağdaki alan yüzdedir: sonuç yüze bölünür (yalnızca çarpmada) */
  readonly percent?: boolean
  /** Verilmezse çarpma */
  readonly op?: MeasureOp
}
export interface OwnershipInput {
  /** Kaydın sahibi: kullanıcı bağlantısı */
  readonly field: string
  /** Verilirse kaydı sahibinin yanında ekibi de görür */
  readonly team?: TeamInput
}
export interface TeamInput {
  /** Ekibi gösteren bağlantı alanı; `id` ise kaydın kendisi ekiptir (proje ve üyeleri) */
  readonly field: string
  /** Üyelik kaydı: aynı modülde, ekibe ve kullanıcıya birer bağlantısı olan kayıt */
  readonly members: string
  /** Ekip kaydındaki lider: kullanıcı bağlantısı. Lider üye olmasa da ekibin kayıtlarını görür */
  readonly lead?: string
}
export interface FeaturesInput {
  readonly publishes?: readonly PublishInput[]
  readonly notifies?: readonly NotifyInput[]
  readonly reminders?: readonly ReminderInput[]
  readonly timeline?: boolean
  readonly ownership?: OwnershipInput
  readonly board?: BoardInput
  readonly requiredBy?: RequiredByInput
  readonly measures?: readonly MeasureInput[]
  readonly calendar?: { readonly date: string; readonly label?: string }
  readonly customFields?: boolean
  /** Listede seçilen kayıtlar birlikte silinir */
  readonly bulkDelete?: boolean
  /** Kayıttan e-posta yazılır, gönderimi kayıtta izlenir (ADR-0024) */
  readonly messages?: MessagesInput
}
export interface MessagesInput {
  /** Alıcı kutusuna önerilen adresin metin alanı */
  readonly email?: string
}

// --- Çözülmüş biçim ---------------------------------------------------------------------------

export type Trigger =
  | { readonly kind: 'create' }
  | { readonly kind: 'transition'; readonly id: string }
  | { readonly kind: 'change'; readonly field: Field }

export interface Publish {
  readonly id: string
  readonly event: string
  /** OpportunityWonV1 */
  readonly const: string
  readonly trigger: Trigger
  readonly on: string
  /** Olay yükü: kayıt kimliği, değişimde from/to ve seçilen alanlar */
  readonly payload: readonly Field[]
  readonly fields: readonly string[]
}
export interface Notify {
  readonly id: string
  readonly trigger: Trigger
  readonly on: string
  readonly to: readonly Field[]
  readonly title: string
}
export interface Reminder {
  readonly id: string
  readonly date: Field
  readonly to: readonly Field[]
  readonly title: string
  readonly days: number
  readonly states: readonly string[]
}
export interface Measure {
  readonly name: string
  readonly label: string
  readonly type: FieldType
  readonly left: Amount
  readonly right: Amount
  readonly percent: boolean
  readonly op: MeasureOp
}
export interface Amount {
  readonly name: string
  readonly label: string
  readonly type: FieldType
}
export interface Board {
  readonly label: string
  /** Verilmezse sütunlar durumlardır */
  readonly link?: Field
  readonly order?: string
  readonly amount?: Amount
  readonly fields: readonly Field[]
  readonly states: readonly string[]
}
/** Bağlı kayıttan okunan değerler: kopyalanan alanlar ve zorunluluk işaretleri */
export interface Link {
  readonly field: Field
  readonly relation: Relation
  readonly reads: readonly Leaf[]
  readonly copies: ReadonlyArray<{ readonly field: Field; readonly source: Leaf }>
  readonly rules: ReadonlyArray<{ readonly flag: Leaf; readonly field: Field }>
}
export interface Team {
  readonly input: TeamInput
  /** Yoksa kaydın kendisi ekiptir */
  readonly field?: Field
  /** Üyelik tablosu, ekip ve kullanıcı kolonları */
  readonly members: { readonly tableProp: string; readonly group: string; readonly user: string }
  readonly lead?: { readonly tableProp: string; readonly column: string }
}
export interface Features {
  readonly publishes: readonly Publish[]
  readonly notifies: readonly Notify[]
  readonly reminders: readonly Reminder[]
  readonly timeline: boolean
  readonly owner?: Field
  readonly team?: Team
  readonly board?: Board
  readonly links: readonly Link[]
  readonly measures: readonly Measure[]
  readonly calendar?: { readonly field: Field; readonly label: string }
  readonly customFields: boolean
  /** Listede seçilen kayıtlarda çalışan düğmeler; `delete` silmedir (ADR-0023) */
  readonly bulk: readonly string[]
  readonly messages?: { readonly email?: Field }
}
export const NO_FEATURES: Features = { publishes: [], notifies: [], reminders: [], timeline: false, links: [], measures: [], customFields: false, bulk: [] }

/** Aynı modülde builder ile üretilmiş kayıt */
export interface OwnEntity {
  readonly tableProp: string
  readonly fields: readonly Field[]
}
export interface FeatureTarget {
  readonly tableProp?: string
  readonly entityOf?: (name: string) => OwnEntity | undefined
  readonly moduleId: string
  readonly name: string
  readonly pluralLabel: string
  readonly fields: readonly Field[]
  readonly relations: Readonly<Record<string, Relation>>
  readonly machine?: Machine | undefined
  readonly lines?: Lines | undefined
}


/** Yazışma izninin adı */
export const WRITE_MESSAGE = 'write-message'

/** Düğme ve izin adıyla çakışan rotalar */
const TAKEN = { board: ['board', 'move'], calendar: ['calendar'] } as const

function unique(what: string, names: readonly string[]): void {
  const twice = names.find((n, i) => names.indexOf(n) !== i)
  if (twice) throw new FieldSpecError(`${what}: "${twice}" iki kez tanımlanmış`)
}

/** Kaydın sayı alanları, belge toplamları ve hesaplanan ölçüleri */
export function amountsOf(t: Pick<FeatureTarget, 'fields' | 'lines'>, measures: readonly Measure[] = []): Amount[] {
  const pick = ({ name, label, type }: Amount) => ({ name, label, type })
  return [...(t.lines?.totals ?? []).map(pick), ...openFields(t.fields).filter(isNumeric).map(pick), ...measures.map(pick)]
}

/** Ölçüler raporlardan önce çözülür: rapor toplamında kullanılır. */
export function resolveMeasures(input: FeaturesInput, t: FeatureTarget): Measure[] {
  const amounts = amountsOf(t)
  const out = (input.measures ?? []).map((m): Measure => {
    const at = `"${m.name}" ölçüsü`
    if (!CAMEL.test(m.name)) throw new FieldSpecError(`${at}: ad camelCase olmalı (örnek: weightedRevenue)`)
    if ([...t.fields, ...amounts].some((f) => f.name === m.name) || ['id', 'status', 'version', 'createdAt', 'updatedAt', 'companyId', 'month'].includes(m.name))
      throw new FieldSpecError(`${at}: bu ad kayıtta zaten var`)
    checkLabel(at, m.label)
    const pick = (name: string) => {
      const found = amounts.find((a) => a.name === name)
      if (!found) throw new FieldSpecError(`${at}: "${name}" sayı alanı ya da belge toplamı değil`)
      return found
    }
    const [left, right] = [pick(m.left), pick(m.right)]
    const op = m.op ?? 'times'
    if (!Object.hasOwn(MEASURE_OPS, op)) throw new FieldSpecError(`${at}: işlem ${Object.keys(MEASURE_OPS).join(', ')} olmalı`)
    if (m.percent && op !== 'times') throw new FieldSpecError(`${at}: yüzde yalnızca çarpmada kullanılır`)
    if (left.name === right.name) throw new FieldSpecError(`${at}: iki farklı alan seçin`)
    return {
      name: m.name,
      label: m.label?.trim() || m.name,
      type: left.type === 'money' || right.type === 'money' ? 'money' : 'decimal',
      left,
      right,
      percent: m.percent === true,
      op,
    }
  })
  unique('ölçü', out.map((m) => m.name))
  return out
}

/** Düzenleyicide ekip, üyelik ve lider seçenekleri: modülün kayıtları, kendi içindeki bağlantıları ve kullanıcı alanları */
export interface TeamChoice {
  readonly name: string
  readonly label: string
  readonly links: readonly string[]
  readonly users: ReadonlyArray<{ readonly name: string; readonly label: string }>
}
export function teamChoices(definitions: ReadonlyArray<{ readonly name: string; readonly label?: string; readonly fields: readonly FieldInput[] }>): TeamChoice[] {
  return definitions.map((d) => {
    const fields = buildFields(d.fields, { record: true })
    return {
      name: d.name,
      label: d.label ?? d.name,
      links: fields.flatMap((f) => (f.target && !f.target.module ? [f.target.entity] : [])),
      users: fields.filter(isUser).map((f) => ({ name: f.name, label: f.label })),
    }
  })
}

function resolveTeam(input: TeamInput, t: FeatureTarget, owner: Field): Team {
  const at = 'ekip kuralı'
  const self = input.field === 'id'
  const field = self ? undefined : t.fields.find((f) => f.name === input.field)
  const group = self ? t.name : field?.target && !field.target.module ? field.target.entity : undefined
  if (!group || (field && group === t.name)) throw new FieldSpecError(`${at}: "${input.field}" bu modüldeki bir ekip kaydına bağlantı olmalı (kaydın kendisi ekipse "id")`)
  if (field && (field.readOnly || field.showWhen || field.copyFrom))
    throw new FieldSpecError(`${at}: "${field.name}" salt okunur, koşullu ya da kopyalanan bir alan olamaz`)
  const members = t.entityOf?.(input.members)
  if (!members) throw new FieldSpecError(`${at}: "${input.members}" bu modülde builder ile üretilmiş bir kayıt değil; önce üyelik kaydını oluşturun`)
  const only = (what: string, found: readonly Field[]) => {
    if (found.length !== 1) throw new FieldSpecError(`${at}: "${input.members}" kaydında ${what} tam bir bağlantı olmalı (bulunan: ${found.length})`)
    return found[0]!.column
  }
  const toGroup = (f: Field) => f.target?.entity === group && (!f.target.module || f.target.module === t.moduleId)
  let lead: Team['lead']
  if (input.lead) {
    const home = self ? { tableProp: t.tableProp ?? '', fields: t.fields } : t.entityOf?.(group)
    const f = home?.fields.find((x) => x.name === input.lead)
    if (!home || !f || !isUser(f)) throw new FieldSpecError(`${at}: "${input.lead}" ${group} kaydında kullanıcı bağlantısı (base.user) olmalı`)
    // Kaydın kendisi ekipse sahibi zaten görür.
    if (f === owner) throw new FieldSpecError(`${at}: kaydın sahibi ayrıca lider olarak verilmez`)
    lead = { tableProp: home.tableProp, column: f.column }
  }
  return {
    input,
    ...(field ? { field } : {}),
    members: { tableProp: members.tableProp, group: only('ekibe', members.fields.filter(toGroup)), user: only('kullanıcıya', members.fields.filter(isUser)) },
    ...(lead ? { lead } : {}),
  }
}

export function resolveFeatures(input: FeaturesInput, t: FeatureTarget, measures: readonly Measure[]): Features {
  const steps = t.machine?.transitions ?? []
  const states = t.machine?.states.map((s) => s.id) ?? []
  const fieldOf = (at: string, name: string) => {
    const f = t.fields.find((x) => x.name === name)
    if (!f) throw new FieldSpecError(`${at}: "${name}" alanı yok`)
    if (f.permission) refuseGuarded(at, f)
    return f
  }
  const trigger = (at: string, on: string): Trigger => {
    if (on === 'create') return { kind: 'create' }
    if (on.startsWith('change:')) {
      const field = fieldOf(at, on.slice(7))
      refuseGuarded(at, field)
      if (field.type === 'number') throw new FieldSpecError(`${at}: "${field.name}" sonradan değişmez`)
      return { kind: 'change', field }
    }
    if (!steps.some((s) => s.id === on)) throw new FieldSpecError(`${at}: "${on}" düğmesi yok (create, change:<alan> ya da düğme kodu verin)`)
    return { kind: 'transition', id: on }
  }
  const users = (at: string, names: readonly string[]) => {
    if (!names.length) throw new FieldSpecError(`${at}: en az bir alıcı alanı gerekli`)
    unique(`${at} alıcısı`, names)
    return names.map((name) => {
      const f = fieldOf(at, name)
      if (!isUser(f)) throw new FieldSpecError(`${at}: "${name}" kullanıcı bağlantısı (base.user) olmalı`)
      return f
    })
  }
  const kebab = (at: string, id: string) => {
    if (!KEBAB.test(id) || id.length > 40) throw new FieldSpecError(`${at}: kod küçük harf ve tire olmalı (örnek: owner-changed)`)
  }
  const title = (at: string, value: string) => {
    if (!value.trim()) throw new FieldSpecError(`${at}: bildirim başlığı gerekli`)
    checkLabel(at, value)
    return value.trim()
  }
  const inStates = (at: string, names: readonly string[] | undefined) => {
    const bad = names?.find((s) => !states.includes(s))
    if (bad) throw new FieldSpecError(`${at}: "${bad}" durumu yok`)
    unique(`${at} durumu`, names ?? [])
    return names ?? []
  }

  // --- Olaylar ve bildirimler

  const publishes = (input.publishes ?? []).map((p): Publish => {
    const at = `"${p.event}" olayı`
    kebab(at, p.event)
    const on = trigger(at, p.on)
    const names = p.fields ?? []
    unique(`${at} alanı`, names)
    const id = `${camel(t.name)}Id`
    const totals = t.lines?.totals ?? []
    const base = (name: string, type: FieldType, label: string): Field => ({ name, column: column(name), type, required: true, label })
    const change = on.kind === 'change' ? (['from', 'to'] as const).map((name): Field => ({ ...on.field, name, required: on.field.type === 'bool' })) : []
    const payload = [
      base(id, 'text', 'Kayıt'),
      ...change,
      ...names.map((name): Field => {
        const total = totals.find((x) => x.name === name)
        if (total) return base(name, total.type, total.label)
        const f = fieldOf(at, name)
        refuseGuarded(at, f)
        // Boş metin olayda yer almaz.
        return { ...f, required: f.type === 'bool' || f.required }
      }),
    ]
    unique(`${at} alanı`, payload.map((f) => f.name))
    return { id: p.event, event: `${t.moduleId}.${p.event}.v1`, const: `${pascal(p.event)}V1`, trigger: on, on: p.on, payload, fields: names }
  })
  unique('olay', publishes.map((p) => p.id))

  const notifies = (input.notifies ?? []).map((n): Notify => {
    const at = `"${n.id}" bildirimi`
    kebab(at, n.id)
    return { id: n.id, trigger: trigger(at, n.on), on: n.on, to: users(at, n.to), title: title(at, n.title) }
  })
  const reminders = (input.reminders ?? []).map((r): Reminder => {
    const at = `"${r.id}" hatırlatması`
    kebab(at, r.id)
    const date = fieldOf(at, r.date)
    if (date.type !== 'date') throw new FieldSpecError(`${at}: "${r.date}" tarih alanı olmalı`)
    const days = r.days ?? 0
    if (!Number.isInteger(days) || Math.abs(days) > 365) throw new FieldSpecError(`${at}: gün sayısı -365 ile 365 arasında tam sayı olmalı`)
    return { id: r.id, date, to: users(at, r.to), title: title(at, r.title), days, states: inStates(at, r.states) }
  })
  unique('bildirim', [...notifies, ...reminders].map((n) => n.id))

  // --- Sahiplik, pano, takvim

  /** Kayıt kurallarının alanı formda her zaman bulunur. */
  const always = (at: string, f: Field) => {
    if (f.readOnly || f.showWhen) throw new FieldSpecError(`${at}: "${f.name}" ${f.readOnly ? 'salt okunur' : 'koşullu'} bir alan; burada kullanılamaz`)
  }
  let owner: Field | undefined
  let team: Team | undefined
  if (input.ownership) {
    owner = fieldOf('kendi kayıtları', input.ownership.field)
    if (!isUser(owner)) throw new FieldSpecError(`kendi kayıtları: "${owner.name}" kullanıcı bağlantısı (base.user) olmalı`)
    // Salt okunur sahibi elle yazılan kural belirler (örnek: aracın sürücüsü); ekip kuralı formdaki sahibe bakar.
    if (!owner.readOnly || input.ownership.team) always('kendi kayıtları', owner)
    if (input.ownership.team) team = resolveTeam(input.ownership.team, t, owner)
    if (steps.some((s) => s.id === 'read-all')) throw new FieldSpecError('"read-all": kendi kayıtları kuralının izni bu adı kullanır; düğmenin kodunu değiştirin')
  }
  const reserved = (part: keyof typeof TAKEN) => {
    const taken = steps.find((s) => (TAKEN[part] as readonly string[]).includes(s.id))
    if (taken) throw new FieldSpecError(`"${taken.id}": ekran adresi bu adı kullanır; düğmenin kodunu değiştirin`)
  }

  let board: Board | undefined
  if (input.board) {
    const b = input.board
    const at = 'pano'
    reserved('board')
    checkLabel(at, b.label)
    const byStatus = b.by === 'status'
    let link: Field | undefined
    if (byStatus) {
      if (!t.machine) throw new FieldSpecError(`${at}: durumlara göre pano için kaydın durumları olmalı`)
      if (b.order) throw new FieldSpecError(`${at}: sütun sırası yalnızca bağlantılı panoda verilir`)
    } else {
      link = fieldOf(at, b.by)
      always(at, link)
      if (link === team?.field) throw new FieldSpecError(`${at}: ekip kuralının "${link.name}" alanı sürüklemeyle değiştirilemez`)
      const relation = t.relations[link.name]
      if (!relation || relation.module) throw new FieldSpecError(`${at}: "${b.by}" bu modüldeki bir kayda bağlantı olmalı (ya da status)`)
      if (relation.key === t.name) throw new FieldSpecError(`${at}: sütunlar kaydın kendisi olamaz`)
      if (b.order && !relation.readable.some((l) => l.path === b.order)) throw new FieldSpecError(`${at}: ${relation.key} kaydında "${b.order}" alanı yok`)
    }
    const amount = b.amount ? amountsOf(t, measures).find((a) => a.name === b.amount) : undefined
    if (b.amount && !amount) throw new FieldSpecError(`${at}: "${b.amount}" sayı alanı, belge toplamı ya da ölçü değil`)
    const shown = (b.fields ?? []).map((name) => {
      const f = fieldOf(at, name)
      if (f.type === 'textarea') throw new FieldSpecError(`${at}: "${name}" uzun metin; kartta gösterilmez`)
      return f
    })
    unique('panodaki alan', shown.map((f) => f.name))
    board = { label: b.label?.trim() || `${t.pluralLabel} panosu`, ...(link ? { link } : {}), ...(b.order ? { order: b.order } : {}), ...(amount ? { amount } : {}), fields: shown, states: inStates(at, b.states) }
  }
  let calendar: Features['calendar']
  if (input.calendar) {
    reserved('calendar')
    checkLabel('takvim', input.calendar.label)
    const field = fieldOf('takvim', input.calendar.date)
    if (field.type !== 'date') throw new FieldSpecError(`takvim: "${field.name}" tarih alanı olmalı`)
    calendar = { field, label: input.calendar.label?.trim() || `${t.pluralLabel} takvimi` }
  }

  // --- Bağlı kayıttan okunan değerler

  const links = new Map<string, { field: Field; relation: Relation; copies: Array<Link['copies'][number]>; rules: Array<Link['rules'][number]> }>()
  const linkOf = (at: string, name: string) => {
    const field = fieldOf(at, name)
    const relation = t.relations[name]
    if (!relation) throw new FieldSpecError(`${at}: "${name}" kayıt bağlantısı değil`)
    always(at, field)
    if (relation.key === t.name) throw new FieldSpecError(`${at}: kaydın kendisine bağlantı kullanılamaz`)
    if (!links.has(name)) links.set(name, { field, relation, copies: [], rules: [] })
    return links.get(name)!
  }
  const leafOf = (at: string, relation: Relation, path: string) => {
    const leaf = relation.readable.find((l) => l.path === path)
    if (!leaf || leaf.path.includes('.')) throw new FieldSpecError(`${at}: ${relation.key} kaydında okunabilen "${path}" alanı yok`)
    return leaf
  }
  for (const f of t.fields) {
    if (!f.copyFrom) continue
    const at = `"${f.name}" alanına kopyalama`
    const [name = '', path = ''] = f.copyFrom.split(/\.(.*)/s, 2)
    const link = linkOf(at, name)
    if (link.field === f) throw new FieldSpecError(`${at}: alan kendisine kopyalanamaz`)
    if (f.required || !['text', 'textarea', 'int', 'decimal', 'money', 'date', 'relation'].includes(f.type))
      throw new FieldSpecError(`${at}: isteğe bağlı metin, sayı, tarih ya da kayıt bağlantısı alanında kullanılır`)
    const source = leafOf(at, link.relation, path)
    // Aynı modülün kaydı tablodan okunur; izne bağlı değer açık bir alana kopyalanırsa herkese görünür.
    const home = link.relation.module ? undefined : t.entityOf?.(link.relation.key)?.fields.find((x) => x.name === path)
    if (home?.permission && !f.permission) throw new FieldSpecError(`${at}: "${path}" izne bağlı bir alan; kopyalandığı alan da izne bağlı olmalı`)
    const wanted = f.type === 'int' ? 'number' : 'string'
    if (source.shape.kind !== wanted && !(isTextual(f) && source.shape.kind === 'enum')) throw new FieldSpecError(`${at}: "${path}" türü uymuyor`)
    link.copies.push({ field: f, source })
  }
  if (input.requiredBy) {
    const at = 'bağlı kayda göre zorunlu alan'
    const link = linkOf(at, input.requiredBy.field)
    const rules = Object.entries(input.requiredBy.rules)
    if (!rules.length) throw new FieldSpecError(`${at}: en az bir kural gerekli`)
    for (const [path, name] of rules) {
      const flag = leafOf(at, link.relation, path)
      if (flag.shape.kind !== 'boolean') throw new FieldSpecError(`${at}: ${link.relation.key} kaydındaki "${path}" evet/hayır alanı olmalı`)
      const field = fieldOf(at, name)
      always(at, field)
      if (field.required || field.type === 'bool' || field.type === 'number') throw new FieldSpecError(`${at}: "${name}" isteğe bağlı bir alan olmalı`)
      link.rules.push({ flag, field })
    }
  }

  const bulk = [...steps.filter((x) => x.bulk).map((x) => x.id), ...(input.bulkDelete ? ['delete'] : [])]
  const clash = bulk.length ? steps.find((x) => x.id.startsWith('bulk-')) : undefined
  if (clash) throw new FieldSpecError(`"${clash.id}": toplu işlemlerin adresi "bulk-" ile başlar; düğmenin kodunu değiştirin`)

  let messages: Features['messages']
  if (input.messages) {
    const at = 'yazışma'
    if (steps.some((s) => s.id === WRITE_MESSAGE)) throw new FieldSpecError(`"${WRITE_MESSAGE}": yazışma izni bu adı kullanır; düğmenin kodunu değiştirin`)
    const { email } = input.messages
    const field = email === undefined ? undefined : fieldOf(at, email)
    if (field) refuseGuarded(at, field)
    if (field && field.type !== 'text') throw new FieldSpecError(`${at}: "${field.name}" metin alanı olmalı (alıcının e-posta adresi)`)
    messages = field ? { email: field } : {}
  }

  return {
    publishes,
    notifies,
    reminders,
    timeline: input.timeline === true,
    ...(owner ? { owner } : {}),
    ...(team ? { team } : {}),
    ...(board ? { board } : {}),
    links: [...links.values()].map((l) => ({
      ...l,
      reads: [...new Map([...l.copies.map((x) => x.source), ...l.rules.map((x) => x.flag)].map((leaf) => [leaf.path, leaf])).values()],
    })),
    measures,
    ...(calendar ? { calendar } : {}),
    customFields: input.customFields === true,
    bulk,
    ...(messages ? { messages } : {}),
  }
}

const SECTIONS = ['publishes', 'notifies', 'reminders', 'timeline', 'ownership', 'board', 'requiredBy', 'measures', 'calendar', 'customFields', 'bulkDelete', 'messages']

/** `--features` bayrağı: yanlış yazılan bölüm sessizce atlanmaz. */
export function readFeatures(value: FeaturesInput | undefined): FeaturesInput | undefined {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new FieldSpecError('--features bir JSON nesnesi olmalı')
  const unknown = Object.keys(value).find((k) => !SECTIONS.includes(k))
  if (unknown) throw new FieldSpecError(`--features: "${unknown}" bölümü yok (${SECTIONS.join(', ')})`)
  return value
}

/** Yalnızca verilen bölümleri taşıyan tanım parçası. */
export const featuresInput = (d: FeaturesInput): FeaturesInput => ({
  ...(d.publishes?.length ? { publishes: d.publishes } : {}),
  ...(d.notifies?.length ? { notifies: d.notifies } : {}),
  ...(d.reminders?.length ? { reminders: d.reminders } : {}),
  ...(d.timeline ? { timeline: true } : {}),
  ...(d.ownership ? { ownership: d.ownership } : {}),
  ...(d.board ? { board: d.board } : {}),
  ...(d.requiredBy ? { requiredBy: d.requiredBy } : {}),
  ...(d.measures?.length ? { measures: d.measures } : {}),
  ...(d.calendar ? { calendar: d.calendar } : {}),
  ...(d.customFields ? { customFields: true } : {}),
  ...(d.bulkDelete ? { bulkDelete: true } : {}),
  ...(d.messages ? { messages: d.messages } : {}),
})

/** Başka modüllerin, rollerin ya da kayıtlı verinin kullandığı bölümler sonradan kaldırılamaz. */
export function checkFeaturesChange(before: Features, after: Features): void {
  for (const old of before.publishes) {
    const now = after.publishes.find((p) => p.id === old.id)
    if (!now) throw new FieldSpecError(`"${old.event}": yayımlanan olay sonradan kaldırılamaz (başka modüller dinliyor olabilir)`)
    for (const f of old.payload)
      if (!now.payload.some((x) => x.name === f.name)) throw new FieldSpecError(`"${old.event}": "${f.name}" alanı olaydan çıkarılamaz (başka modüller okuyor olabilir)`)
    const added = now.payload.find((f) => f.required && !old.payload.some((x) => x.name === f.name))
    // Yolda olan eski olaylar yeni alanı taşımaz.
    if (added) throw new FieldSpecError(`"${old.event}": sonradan eklenen "${added.name}" alanı isteğe bağlı olmalı; yeni bir olay tanımlayın`)
  }
  if (before.owner && before.owner.name !== after.owner?.name)
    throw new FieldSpecError('kendi kayıtları kuralı sonradan kaldırılamaz ya da alanı değiştirilemez (gizli kayıtlar herkese açılır). Görmesi gereken rollere "tümünü görme" iznini verin')
  const { team } = before
  if (team && (team.input.field !== after.team?.input.field || team.input.members !== after.team.input.members))
    throw new FieldSpecError('ekip kuralı sonradan kaldırılamaz, ekip alanı ve üyelik kaydı değiştirilemez (kayıtları görenler değişir)')
  if (before.messages && !after.messages) throw new FieldSpecError('yazışma sonradan kapatılamaz (gönderilmiş iletiler görünmez olur). Yeni ileti yazılmasın istiyorsanız iznini rollerden kaldırın')
  if (before.customFields && !after.customFields) throw new FieldSpecError('özel alanlar sonradan kapatılamaz (şirketler alan tanımlamış olabilir)')
}
