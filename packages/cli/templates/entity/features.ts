/**
 * Kaydın kendi yeteneklerinin şablonları (src/features.ts). Verilmeyen bölüm hiçbir satır üretmez.
 *
 *   signals     olay yayımlama ve bildirim
 *   reminders   her gün çalışan hatırlatma işi
 *   extras      geçmiş ve özel alan sorguları
 *   board       pano ekranı ve kartı taşıma
 *   calendar    takvim ekranı
 */
import { MEASURE_OPS, type Amount, type Link, type MeasureOp, type Team, type Trigger } from '../../src/features.ts'
import { fieldAction, inputFields, isTextual, isUser, keyField, type Field } from '../../src/fields.ts'
import { titleOf } from '../../src/design.ts'
import { camel, column, pascal, q } from '../../src/naming.ts'
import type { Relation } from '../../src/relations.ts'
import {
  afterSave,
  askingSteps,
  changesName,
  detailType,
  guardedFields,
  hasAsks,
  hasSignals,
  hidden,
  machineName,
  relationName,
  secretFields,
  selectOptions,
  selectType,
  shownName,
  signalName,
  teamsArg,
  teamsImport,
  teamsParam,
  teamsType,
  totalsOf,
  transitionsTable,
  visibleName,
  type EntityContext,
} from './context.ts'
import { choicesQuery, hasApproval, hasEventCommands } from './access.ts'

const perm = (c: EntityContext, action: string) => `${c.module.id}.${c.name}.${action}`
const msg = (c: EntityContext, verb: string) => `${c.module.id}.${verb}-${c.name}.v1`

// --- Hangi parça üretilir ----------------------------------------------------------------------

export const hasReminders = (c: EntityContext) => c.features.reminders.length > 0
export const hasExtras = (c: EntityContext) => c.features.timeline || c.features.customFields
export const hasMove = (c: EntityContext) => !!c.features.board?.link
export const hasViews = (c: EntityContext) => !!(c.features.board || c.features.calendar)

export const moveCommand = (c: EntityContext) => `Move${c.pascal}`
export const timelineQuery = (c: EntityContext) => `Get${c.pascal}Timeline`
export const customFieldsQuery = (c: EntityContext) => `Get${c.pascal}CustomFields`
const valuesType = (l: Link) => `${pascal(l.field.name)}Values`
const valuesOf = (l: Link) => `${l.field.name}Values`

// --- Sözleşme ---------------------------------------------------------------------------------

export const measureMembers = (c: EntityContext): string =>
  c.features.measures.map((m) => `\n  /** ${m.label}: ${m.left.label} ${MEASURE_OPS[m.op]} ${m.right.label}; biri boşsa null */\n  readonly ${m.name}: string | null`).join('')

export const customMember = (c: EntityContext): string =>
  c.features.customFields ? '\n  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */\n  readonly custom?: Readonly<Record<string, unknown>>' : ''

/** contracts/<kayıt>.ts: sdk'dan alınan ek türler */
export const contractTypes = (c: EntityContext): string[] => (c.features.customFields ? ['type CustomFieldDefinition', 'type CustomFieldValues'] : [])

export function featureContracts(c: EntityContext): string {
  const { board, timeline, customFields } = c.features
  return [
    ...(board?.link
      ? [
          `/** İzin: ${perm(c, 'update')}. Panoda sürükleme: kaydı başka bir sütuna (${board.link.label}) taşır. */
export const ${moveCommand(c)} = defineCommand<{ readonly id: string; readonly ${board.link.name}: string }, ${detailType(c)}>(${q(msg(c, 'move'))})`,
        ]
      : []),
    ...(timeline
      ? [
          `export interface ${c.pascal}TimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: ${perm(c, 'read')}. Kaydın geçmişi, en yeni önce. */
export const ${timelineQuery(c)} = defineQuery<{ readonly id: string }, ${c.pascal}TimelineItem[]>(${q(`${c.module.id}.get-${c.name}-timeline.v1`)})`,
        ]
      : []),
    ...(customFields
      ? [
          `/** İzin: ${perm(c, 'read')}. Şirketin özel alan tanımları ve kaydın değerleri. */
export const ${customFieldsQuery(c)} = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  ${q(`${c.module.id}.get-${c.name}-custom-fields.v1`)}
)`,
        ]
      : []),
  ]
    .map((s) => `${s}\n`)
    .join('')
}

// --- application/<kayıt>.ts -------------------------------------------------------------------

const amountColumn = (c: EntityContext, a: Amount) =>
  c.fields.find((f) => f.name === a.name)?.column ?? totalsOf(c).find((t) => t.name === a.name)!.column

const MEASURE_FN: Readonly<Record<MeasureOp, string>> = { times: 'multiplyDecimals', plus: 'addDecimals', minus: 'subtractDecimals' }
/** Ölçülerin sdk'dan aldığı işlevler */
export const measureImports = (c: EntityContext): string[] => [...new Set(c.features.measures.map((m) => MEASURE_FN[m.op]))].sort()
export const measureValues = (c: EntityContext): string =>
  c.features.measures
    .map((m) => `\n    ${m.name}: ${MEASURE_FN[m.op]}(r.${amountColumn(c, m.left)}, r.${amountColumn(c, m.right)}${m.percent ? ', { percent: true }' : ''}),`)
    .join('')

/** Bağlı kayıtlara göre dolan ve denetlenen alanlar */
const linkedFields = (c: EntityContext): Field[] => [
  ...new Map(c.features.links.flatMap((l) => [l.field, ...l.copies.map((x) => x.field), ...l.rules.map((x) => x.field)]).map((f) => [f.name, f])).values(),
]
const leafType = (l: Link['reads'][number]) => {
  const base = l.shape.kind === 'enum' ? 'string' : l.shape.kind
  return l.required ? base : `${base} | null`
}

/** Refs arayüzüne eklenen okumalar ve türleri */
export const linkTypes = (c: EntityContext): string =>
  c.features.links
    .map(
      (l) => `/** ${l.field.label} kaydından okunan değerler */
export interface ${valuesType(l)} {
  readonly label: string
${l.reads.map((r) => `  readonly ${r.path}: ${leafType(r)}`).join('\n')}
}
`
    )
    .join('')
export const linkMembers = (c: EntityContext): string =>
  c.features.links.map((l) => `\n  ${valuesOf(l)}(id: string): Promise<${valuesType(l)} | undefined>`).join('')

/** infrastructure/adapters/<kayıt>-refs.ts: aynı modülde tablo satırı, başka modülde kayıt sorgusu. */
export function linkAdapters(c: EntityContext, ask: (r: Relation, id: string) => string): string[] {
  return c.features.links.map((l) => {
    const r = l.relation
    const own = !r.module
    const label = r.labels.at(-1)!
    const read = (path: string, kind: string) => (own ? `r.${column(path)}${kind === 'boolean' ? ' === 1' : ''}` : `r.${path}`)
    return `  ${valuesOf(l)}: async (id) => {
    const r = await ${own ? `t.${r.tableProp}.findOne({ id })` : ask(r, 'id')}
    return r && { label: ${own ? `r.${column(label)}` : `r.${label}`}, ${l.reads.map((x) => `${x.path}: ${read(x.path, x.shape.kind)}${!own && !x.required ? ' ?? null' : ''}`).join(', ')} }
  },`
  })
}

const guardedInputs = (c: EntityContext) => inputFields(guardedFields(c))

/** application/<kayıt>.ts: izne bağlı alanların okunması ve yazılması. */
function guardHelpers(c: EntityContext): string {
  const guarded = guardedFields(c)
  if (!guarded.length) return ''
  const groups = [...Map.groupBy(guarded, (f) => f.permission!)]
  const inputs = guardedInputs(c)
  const viewer = "Pick<HandlerContext, 'principal' | 'can'>"
  return `
/** İzne bağlı alanlar: izin → izni olmayana dönen boş değerler */
const GUARDED = {
${groups.map(([id, list]) => `  ${q(perm(c, fieldAction(id)))}: { ${list.map((f) => `${f.name}: ${isTextual(f) ? "''" : 'null'}`).join(', ')} },`).join('\n')}
} as const satisfies Readonly<Record<string, Partial<${c.pascal}Dto>>>

async function blanks(ctx: ${viewer}): Promise<Partial<${c.pascal}Dto>> {
  let out: Partial<${c.pascal}Dto> = {}
  if (ctx.principal?.kind === 'system') return out
  for (const [permission, values] of Object.entries(GUARDED)) if (!(await ctx.can(permission))) out = { ...out, ...values }
  return out
}
/** Kullanıcının göremediği değerleri boşaltır ve adlarını \`withheld\` içinde bildirir. Kayıt döndüren her sonuç buradan geçer. */
export async function ${shownName(c)}(ctx: ${viewer}): Promise<<T extends ${c.pascal}Dto>(d: T) => T> {
  const blank = await blanks(ctx)
  const withheld = Object.keys(blank)
  return (d) => (withheld.length ? { ...d, ...blank, withheld } : d)
}
${
  inputs.length
    ? `
/** Kayıttaki değerler, girdi biçiminde */
const KEPT: Readonly<Record<string, (row: ${c.pascal}Row) => Partial<${c.pascal}Input>>> = {
${inputs.map((f) => `  ${f.name}: (r) => (${isTextual(f) ? `{ ${f.name}: r.${f.column} }` : `r.${f.column} === null ? {} : { ${f.name}: r.${f.column}${f.type === 'select' ? ` as ${selectType(c, f)}` : ''} }`}),`).join('\n')}
}
/** Göremediği alana değer yazan kullanıcı reddedilir; boş bıraktığında kayıttaki değer silinmez. */
async function keepWithheld<T extends ${c.pascal}Input>(ctx: HandlerContext, input: T, before?: ${c.pascal}Row): Promise<T> {
  const given = new Map<string, unknown>(Object.entries(input))
  const issues: Array<{ path: string; message: string }> = []
  let out = input
  for (const name of Object.keys(await blanks(ctx))) {
    if ((given.get(name) ?? '') !== '') issues.push({ path: name, message: 'bu alanı değiştirme izniniz yok' })
    else if (before) out = { ...out, ...KEPT[name]?.(before) }
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
  return out
}
`
    : ''
}`
}

/** "Kendi ve ekibinin kayıtları" kuralı: okuma koşulu ve kaydı kime vermenin serbest olduğu. */
function teamHelpers(c: EntityContext, owner: Field, team: Team): string {
  const { field } = team
  const group = field ? `input.${field.name}` : 'before?.id'
  const free = !owner.required && !field?.required
  return `
const READ_ALL = ${q(perm(c, 'read-all'))}

/** Kullanıcının üyesi${team.lead ? ' ya da lideri' : ''} olduğu ekipler; composition root bağlar (infrastructure/adapters/${c.name}-teams.ts). */
export interface ${teamsType(c)} {
  ofUser(userId: string): Promise<readonly string[]>
}

/**
 * Kayıt kuralı "kendi ve ekibinin kayıtları": ${perm(c, 'read-all')} izni olmayan kullanıcı kendisinin ve
 * ekiplerinin kayıtlarını${free ? `, bir de ${field ? 'sahibi ve ekibi' : 'sahibi'} atanmamış olanları` : ''} görür; öbür kayıtlar yokmuş gibi davranılır (404).
 */
async function ${c.camel}Scope(ctx: Pick<HandlerContext, 'principal' | 'can'>${teamsParam(c)}): Promise<Array<TableFilter<${c.pascal}Row>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  if (!me) return []
  return [{ ${owner.column}: me }, { ${field?.column ?? 'id'}: { in: [...(await teams.ofUser(me))] } }${free ? `, { ${owner.column}: null${field ? `, ${field.column}: null` : ''} }` : ''}]
}
/** Aynı kural, okunmuş kayıtta */
export async function ${visibleName(c)}(ctx: Pick<HandlerContext, 'principal' | 'can'>${teamsParam(c)}): Promise<(row: Pick<${c.pascal}Row, ${q(owner.column)} | ${q(field?.column ?? 'id')}>) => boolean> {
  const scope = await ${c.camel}Scope(ctx${teamsArg(c)})
  return (row) => matchesAny<${c.pascal}Row>(scope, row)
}

/**
 * Tümünü görme izni olmayan kullanıcı kaydı kendine ya da ortak ekibindeki birine verir${field ? ', yalnızca kendi ekiplerinden birine\n * taşır' : ''}. Sahip boş bırakılırsa ${field ? 'kayıt ekibin sırasında kalır; ekibi de yoksa' : 'yeni kayıt'} kullanıcının olur.
 */
async function assignOwner<T extends Pick<${c.pascal}Input, ${q(owner.name)}${field ? ` | ${q(field.name)}` : ''}>>(ctx: HandlerContext${teamsParam(c)}, input: T, before?: ${c.pascal}Row): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return input
  const mine = await teams.ofUser(me)
  const group = ${group}
  const owner = input.${owner.name}${
    field
      ? `
  if (group && group !== before?.${field.column} && !mine.includes(group))
    throw new ValidationError('Geçersiz girdi', [{ path: ${q(field.name)}, message: 'yalnızca kendi ekibinizi seçebilirsiniz' }])`
      : ''
  }
  if (!owner) return ${field ? 'group || ' : ''}(before && !before.${owner.column}) ? input : { ...input, ${owner.name}: me }
  if (owner === me || owner === before?.${owner.column}) return input
  if (group && mine.includes(group) && (await teams.ofUser(owner)).includes(group)) return input
  throw new ValidationError('Geçersiz girdi', [{ path: ${q(owner.name)}, message: 'kaydı yalnızca kendinize ya da ortak ekibinizdeki birine verebilirsiniz' }])
}
`
}

/** infrastructure/adapters/<kayıt>-teams.ts: üyelik satırlarından kullanıcının ekipleri. */
export function teamsAdapter(c: EntityContext, tables: { readonly type: string; readonly file: string }): string {
  const { members, lead } = c.features.team!
  const props = [...new Set([members.tableProp, ...(lead ? [lead.tableProp] : [])])]
  return `/** ${c.pluralLabel}: kullanıcının ekipleri (üreten: atlas make:entity). Üyelik satırı silinince ekip kayıtları da görünmez olur. */
import type { ${teamsType(c)} } from '../../application/${c.name}.ts'
import type { ${tables.type} } from '../../application/${tables.file}'

export const ${c.camel}Teams = (t: Pick<${tables.type}, ${props.map(q).join(' | ')}>): ${teamsType(c)} => ({
  async ofUser(userId) {${
    lead
      ? `
    const [members, led] = await Promise.all([t.${members.tableProp}.find({ ${members.user}: userId }), t.${lead.tableProp}.find({ ${lead.column}: userId })])
    return [...new Set([...members.map((m) => m.${members.group}), ...led.map((x) => x.id)])]`
      : `
    return [...new Set((await t.${members.tableProp}.find({ ${members.user}: userId })).map((m) => m.${members.group}))]`
  }
  },
})
`
}

/** Kayıt işleyicilerinden önceki yardımcılar: görünürlük, sahip atama, bağlı kayıt kuralları, değişiklik farkı. */
export function featureHelpers(c: EntityContext): string {
  const { owner, team, links, timeline } = c.features
  const out: string[] = []
  // Sahibini sistemin yazdığı kayıt, sahibi yokken yalnızca tümünü görenlere açıktır.
  const unowned = !!owner && !owner.required && !owner.readOnly
  if (owner && !team)
    out.push(`
const READ_ALL = ${q(perm(c, 'read-all'))}

/**
 * Kayıt kuralı "kendi kayıtları": ${perm(c, 'read-all')} izni olmayan kullanıcı yalnızca kendisinin${unowned ? ' ve\n * sahibi atanmamış' : ''} kayıtları${unowned ? '' : '\n *'} görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function ${c.camel}Scope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<${c.pascal}Row>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [${unowned ? `{ ${owner.column}: null }, ` : ''}...(me ? [{ ${owner.column}: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function ${visibleName(c)}(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<${c.pascal}Row, ${q(owner.column)}>) => boolean> {
  const scope = await ${c.camel}Scope(ctx)
  return (row) => matchesAny<${c.pascal}Row>(scope, row)
}
${
  owner.readOnly
    ? ''
    : `
/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine alır; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<${c.pascal}Input, ${q(owner.name)}>>(ctx: HandlerContext, input: T, before?: ${c.pascal}Row): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.${owner.name} === me || (await ctx.can(READ_ALL))) return input
  if (!input.${owner.name}) return before && !before.${owner.column} ? input : { ...input, ${owner.name}: me }
  throw new ValidationError('Geçersiz girdi', [{ path: ${q(owner.name)}, message: 'kaydı başkasına vermek için tümünü görme izni gerekir' }])
}
`
}`)
  if (owner && team) out.push(teamHelpers(c, owner, team))
  out.push(guardHelpers(c))
  if (links.length) {
    const type = `Pick<${c.pascal}Input, ${linkedFields(c).map((f) => q(f.name)).join(' | ')}>`
    out.push(`
/**
 * Bağlı kayda göre değerler ve zorunluluklar. Bağlantı değişince boş ya da elle değiştirilmemiş alan bağlı
 * kayıttan dolar; bağlı kaydın istediği alanlar boşsa kayıt reddedilir.
 */
async function applyLinks<T extends ${type}>(refs: ${c.pascal}Refs, input: T, before?: ${c.pascal}Row): Promise<T> {
  let out = input
  const issues: Array<{ path: string; message: string }> = []
  const missing: string[] = []
${links
  .map((l) => {
    const name = l.field.name
    const copies = l.copies.map(({ field: f, source }) => {
      const empty = isTextual(f) ? `!out.${f.name}` : `out.${f.name} === undefined`
      const value = `source.${source.path}`
      const free = `${empty} || out.${f.name} === before?.${f.column}`
      return `if (${source.required ? free : `${value} !== null && (${free})`}) out = { ...out, ${f.name}: ${value} }`
    })
    const rules = l.rules.map(({ flag, field: f }) => {
      const empty = isTextual(f) ? `!out.${f.name}` : `out.${f.name} === undefined`
      return `if (source?.${flag.path} && ${empty}) {
      issues.push({ path: ${q(f.name)}, message: \`"\${source.label}" için zorunlu\` })
      missing.push(${q(f.label)})
    }`
    })
    return `  if (out.${name}) {
    const source = await refs.${valuesOf(l)}(out.${name})${copies.length ? `\n    if (source && out.${name} !== before?.${l.field.column}) {\n      ${copies.join('\n      ')}\n    }` : ''}${rules.length ? `\n    ${rules.join('\n    ')}` : ''}
    if (issues.length) throw new ValidationError(\`"\${source?.label}" için önce şu alanları doldurun: \${missing.join(', ')}.\`, issues)
  }`
  })
  .join('\n')}
  return out
}
`)
  }
  if (timeline) {
    const audited = [...c.fields.filter((f) => f.type !== 'number' && f.type !== 'secret').map((f) => f.name), ...(c.machine ? ['status'] : []), ...totalsOf(c).map((t) => t.name)]
    const diff = `auditDiff({ ...to${c.pascal}(before) }, { ...to${c.pascal}(after) }, [${audited.map(q).join(', ')}])`
    const secrets = secretFields(c)
    out.push(`
/** Geçmişte görünen alan farkı */
export const ${changesName(c)} = (before: ${c.pascal}Row, after: ${c.pascal}Row) =>
  ${secrets.length ? `({ ...${diff}, ...secretChanges(before, after, { ${secrets.map((f) => `${f.name}: ${q(f.column)}`).join(', ')} }) })` : diff}
`)
  }
  return out.join('')
}

/** Sahip formdan gelir; salt okunur sahip komut girdisinde yoktur. */
const ownedInput = (c: EntityContext) => !!c.features.owner && !c.features.owner.readOnly

/** Kural hesabı satır eklemeden önce çalışır: sahip, izne bağlı alan, sonra bağlı kayıt. */
export const prepareInput = (c: EntityContext, before = ''): string => {
  // [ara adım adı, çağrı]; son adımın sonucu `input` olur.
  const steps: Array<(given: string) => readonly [string, string]> = [
    ...(ownedInput(c) ? [(v: string) => ['owned', `await assignOwner(ctx${teamsArg(c)}, ${v}${before})`] as const] : []),
    ...(guardedInputs(c).length ? [(v: string) => ['kept', `await keepWithheld(ctx, ${v}${before})`] as const] : []),
    ...(c.features.links.length ? [(v: string) => ['linked', `await applyLinks(refs, ${v}${before})`] as const] : []),
  ]
  let last = 'given'
  return steps
    .map((step, i) => {
      const [name, call] = step(last)
      last = i === steps.length - 1 ? 'input' : name
      return `\n      const ${last} = ${call}`
    })
    .join('')
}
/** Girdi önce hazırlanıyorsa işleyicinin parametresi `given` olur. */
export const givenName = (c: EntityContext) => (ownedInput(c) || guardedInputs(c).length || c.features.links.length ? 'given' : 'input')

export const signalImport = (c: EntityContext): string => (hasSignals(c) ? `import { ${signalName(c)} } from './${c.name}-signals.ts'\n` : '')
export const saveCustom = (c: EntityContext, id: string): string =>
  c.features.customFields ? `\n      if (input.custom) await ctx.customFields.set(RESOURCE, ${id}, input.custom, { complete: true })` : ''

/** Komut girdisindeki \`custom\` nesnesi; doğrulama Core özel alan servisindedir. */
export const customReader = (c: EntityContext): string =>
  c.features.customFields
    ? `
/** Girdideki \`custom\` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends ${c.pascal}Input>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError('Geçersiz girdi', [{ path: 'custom', message: 'alan kodu → değer nesnesi olmalı' }])
  return { ...value, custom: custom as Record<string, unknown> }
}
`
    : ''
export const readCustom = (c: EntityContext, value: string): string => (c.features.customFields ? `withCustom(${value}, input)` : value)

/** Panoda sürükleme komutu. */
export function moveHandler(c: EntityContext, result: (row: string) => string): string {
  const link = c.features.board?.link
  if (!link) return ''
  const others = linkedFields(c).filter((f) => f !== link)
  const copies = c.features.links.flatMap((l) => l.copies.map((x) => x.field))
  const from = (f: Field) =>
    isTextual(f) || f.type === 'bool' || f.required ? `${f.name}: before.${f.column}${f.type === 'bool' ? ' === 1' : ''}` : `...(before.${f.column} !== null ? { ${f.name}: before.${f.column}${f.type === 'select' ? ` as ${selectType(c, f)}` : ''} } : {})`
  const linked = c.features.links.length > 0
  const back = (f: Field) => `${f.column}: next.${f.name}${isTextual(f) ? " ?? ''" : ' ?? null'}`
  return `  const move: CommandHandlerRegistration<{ id: string; ${link.name}: string }, ${detailType(c)}> = {
    command: ${moveCommand(c)},
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const ${link.name} = r.text(${q(link.name)}, { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) ?? ''
      r.done()
      return { id, ${link.name} }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before${hidden(c, 'before')}) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})${c.machine ? '\n      assertEditable(before)' : ''}
      if (before.${link.column} === input.${link.name}) return ${result('before')}
      if (!(await refs.${link.name}(input.${link.name}))) throw new ValidationError('Geçersiz girdi', [{ path: ${q(link.name)}, message: 'kayıt bulunamadı' }])
${
  linked
    ? `      const next = await applyLinks(refs, { ${[`${link.name}: input.${link.name}`, ...others.map(from)].join(', ')} }, before)
      const patch = { ${link.column}: input.${link.name}, ${copies.map((f) => `${back(f)}, `).join('')}updated_at: ctx.now().toISOString() }`
    : `      const patch = { ${link.column}: input.${link.name}, updated_at: ctx.now().toISOString() }`
}
      const version = await table.updateVersioned({ id: before.id }, before.version, patch)
      const after: ${c.pascal}Row = { ...before, ...patch, version }${afterSave(c, "'update'", 'after', 'before', '      ')}
      return ${result('after')}
    },
  }

`
}

// --- Olay ve bildirim (signals) -----------------------------------------------------------------

/** Olay yüküne yazılan değer: boş alan olayda yer almaz. */
function payloadEntry(name: string, value: string, f: Field): string {
  if (f.type === 'bool' || f.required) return `${name}: ${value}`
  return `...(${isTextual(f) ? value : `${value} !== null`} ? { ${name}: ${value} } : {})`
}

function condition(t: Trigger): string {
  if (t.kind === 'change') return `before && before.${t.field.name} !== after.${t.field.name}`
  return `on === ${q(t.kind === 'create' ? 'create' : t.id)}`
}

export const eventFile = (id: string) => `contracts/events/${id}.v1.ts`

/** Bildirimin tanıttığı kayıt: "FR-2026-00001 · Depo raf sistemi" */
const recordText = (c: EntityContext, row: string, col: (f: Field) => string): string => {
  const [key, title] = [keyField(c.fields), titleOf(c)]
  const parts = [...new Set([key, title].flatMap((f) => (f ? [f] : [])))]
  if (!parts.length) return q(c.label)
  return parts.length === 1 ? `${row}.${col(parts[0]!)}` : `[${parts.map((f) => `${row}.${col(f)}`).join(', ')}].filter(Boolean).join(' · ')`
}

export function signalsApplication(c: EntityContext): string {
  const { publishes, notifies } = c.features
  const all = [...publishes, ...notifies]
  const usesOn = all.some((x) => x.trigger.kind !== 'change')
  const usesBefore = all.some((x) => x.trigger.kind === 'change')
  const id = `${c.camel}Id`
  const publish = publishes.map((p) => {
    const entries = p.payload.map((f) => {
      if (f.name === id) return `${id}: after.id`
      if (p.trigger.kind === 'change' && (f.name === 'from' || f.name === 'to'))
        return payloadEntry(f.name, `${f.name === 'from' ? 'before' : 'after'}.${p.trigger.field.name}`, p.trigger.field)
      return payloadEntry(f.name, `after.${f.name}`, f)
    })
    return `  if (${condition(p.trigger)})
    ctx.publish(${p.const}, { ${entries.join(', ')} }, { aggregateId: after.id })`
  })
  const notify = notifies.map((n) => {
    const to = n.to.flatMap((f) => (n.trigger.kind === 'change' && n.trigger.field.name === f.name ? [`before.${f.name}`, `after.${f.name}`] : [`after.${f.name}`]))
    return `  if (${condition(n.trigger)}) await notify(ctx, [${to.join(', ')}], ${q(`${c.module.id}.${c.name}-${n.id}`)}, ${q(n.title)}, after)`
  })
  return `/**
 * ${c.pluralLabel}: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import type { HandlerContext } from '@atlas/sdk'
import { ${[...publishes.map((p) => p.const), `type ${c.pascal}Dto`].join(', ')} } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type ${c.pascal}Signal = ${['create', 'update', ...(c.machine?.transitions.map((t) => t.id) ?? [])].map(q).join(' | ')}
${
  notifies.length
    ? `
/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: ${c.pascal}Dto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: ${recordText(c, 'record', (f) => f.name)},
      link: \`/${c.module.id}/${c.plural}/\${record.id}\`,
      resource: { type: ${q(`${c.module.id}.${c.name}`)}, id: record.id },
    })
}
`
    : ''
}
export async function ${signalName(c)}(ctx: HandlerContext, ${usesOn ? 'on' : '_on'}: ${c.pascal}Signal, after: ${c.pascal}Dto, ${usesBefore ? 'before' : '_before'}?: ${c.pascal}Dto): Promise<void> {
${[...publish, ...notify].join('\n')}
}
`
}

// --- Hatırlatma (reminders) ---------------------------------------------------------------------

const remindersCron = (c: EntityContext) => `ATLAS_${column(camel(c.module.id)).toUpperCase()}_${column(c.camel).toUpperCase()}_REMINDERS_CRON`

/** index.ts: günlük iş; saati ortam değişkeniyle değişir. */
export const reminderRegistration = (c: EntityContext): string[] => [
  `ctx.jobs.register(${c.camel}Reminders.job as never)`,
  `ctx.jobs.schedule(${c.camel}Reminders.schedule(process.env.${remindersCron(c)} || '0 8 * * *'))`,
]

export function remindersApplication(c: EntityContext): string {
  const name = `${c.module.id}.${c.name}-reminders`
  const command = `Send${c.pascal}Reminders`
  return `/**
 * ${c.pluralLabel}: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (${remindersCron(c)} ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { ${c.pascal}Row } from './${c.name}.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const ${command} = defineCommand<Record<string, never>, { readonly sent: number }>(${q(`${c.module.id}.send-${c.name}-reminders.v1`)})
const Job = defineJob<void>(${q(name)})
const UPDATE = { permission: ${q(perm(c, 'update'))} } as const
const RESOURCE = ${q(`${c.module.id}.${c.name}`)}
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<${c.pascal}Row>
  readonly to: (row: ${c.pascal}Row) => ReadonlyArray<string | null>${c.machine ? '\n  /** Boşsa bütün durumlar */\n  readonly states: readonly string[]' : ''}
}
export const ${c.camel}ReminderRules: readonly Rule[] = [
${c.features.reminders
  .map(
    (r) => `  {
    id: ${q(r.id)},
    title: ${q(r.title)},
    days: ${r.days},
    on: (date) => ({ ${r.date.column}: date }),
    to: (r) => [${r.to.map((f) => `r.${f.column}`).join(', ')}],${c.machine ? `\n    states: [${r.states.map(q).join(', ')}],` : ''}
  },`
  )
  .join('\n')}
]

export function ${c.camel}ReminderCommandHandlers(table: ScopedTable<${c.pascal}Row>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: ${command},
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError('Bu işlem yalnızca zamanlanmış işe açıktır.')
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of ${c.camel}ReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {${c.machine ? '\n          if (rule.states.length && !rule.states.includes(row.status)) continue' : ''}
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: \`\${RESOURCE}-\${rule.id}\`,
            title: rule.title,
            body: ${recordText(c, 'row', (f) => f.column)},
            link: \`/${c.module.id}/${c.plural}/\${row.id}\`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const ${c.camel}Reminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(${command}, {})
    },
  },
  schedule: (cron) => ({ name: ${q(name)}, job: Job, cron }),
}
`
}

// --- Geçmiş ve özel alanlar (extras) --------------------------------------------------------------

export function extrasApplication(c: EntityContext): string {
  const { timeline, customFields, owner, board } = c.features
  const known: Array<readonly [string, string, string]> = [
    [msg(c, 'create'), 'Kayıt açıldı', 'ti ti-plus'],
    [`${c.module.id}.load-default-${c.plural}.v1`, 'Hazır kayıt olarak eklendi', 'ti ti-download'],
    [msg(c, 'update'), 'Düzenlendi', 'ti ti-pencil'],
    ...(board?.link ? [[msg(c, 'move'), `${board.link.label} değişti`, 'ti ti-arrows-exchange'] as const] : []),
    ...(c.machine?.transitions ?? []).map((t) => [`${c.module.id}.${t.id}-${c.name}.v1`, t.label, 'ti ti-arrow-right'] as const),
    ...(secretFields(c).length ? [[msg(c, 'reveal'), 'Gizli alanlar görüntülendi', 'ti ti-lock-open'] as const] : []),
    ...(hasEventCommands(c) ? [[`${c.module.id}.apply-${c.name}-event.v1`, 'Olayla güncellendi', 'ti ti-activity'] as const] : []),
    ...(hasApproval(c) ? [[`${c.module.id}.apply-${c.name}-approval.v1`, 'Onay sonucu işlendi', 'ti ti-circle-check'] as const] : []),
    ...(c.features.messages ? ([['core.write-message', 'E-posta yazıldı', 'ti ti-mail'], ['core.resend-message', 'E-posta yeniden gönderildi', 'ti ti-send']] as const) : []),
  ]
  const actions = known.filter(([name]) => c.seeds || !name.includes('.load-default-'))
  const labels = [...c.fields.filter((f) => f.type !== 'number'), ...totalsOf(c)].map((f) => `${f.name}: ${q(f.label)}`)
  return `/** ${c.pluralLabel}: ${[...(timeline ? ['kaydın geçmişi'] : []), ...(customFields ? ['özel alanlar'] : [])].join(' ve ')} (üreten: atlas make:entity). */
import { NotFoundError } from '@atlas/kernel'
import { ID, InputReader, ${customFields ? 'type CustomFieldDefinition, type CustomFieldValues, ' : ''}type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ${[...(customFields ? [customFieldsQuery(c)] : []), ...(timeline ? [timelineQuery(c), `type ${c.pascal}TimelineItem`] : [])].join(', ')} } from '../contracts/index.ts'
import { ${owner ? `${visibleName(c)}, ` : ''}${teamsImport(c)}type ${c.pascal}Row } from './${c.name}.ts'

const READ = { permission: ${q(perm(c, 'read'))} } as const
const RESOURCE = ${q(`${c.module.id}.${c.name}`)}
${
  timeline
    ? `
/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = {
${actions.map(([name, label, icon]) => `  ${q(name)}: [${q(label)}, ${q(icon)}],`).join('\n')}
}
const LABELS: Readonly<Record<string, string>> = { ${labels.join(', ')} }
`
    : ''
}
export function ${c.camel}ExtraQueryHandlers(table: ScopedTable<${c.pascal}Row>${teamsParam(c)}) {
  async function assertReadable(id: string, ${owner ? 'ctx' : '_ctx'}: ${owner ? `Parameters<typeof ${visibleName(c)}>[0]` : 'unknown'}) {
    const row = await table.findOne({ id })
    if (!row${hidden(c, 'row')}) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})
  }
${
  timeline
    ? `  const timeline: QueryHandlerRegistration<{ id: string }, ${c.pascal}TimelineItem[]> = {
    query: ${timelineQuery(c)},
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      await assertReadable(input.id, ctx)
      return (await ctx.activity.history(RESOURCE, input.id)).map((e) => {
        const base = { by: e.actorName, at: e.at }
        if (e.kind !== 'change')
          return { ...base, title: { comment: 'Yorum', note: 'Not', attachment: 'Dosya eklendi' }[e.kind], icon: 'ti ti-message', text: e.body ?? '' }
        const [title, icon] = ACTIONS[e.action ?? ''] ?? ['Güncellendi', 'ti ti-refresh']
        const changed = Object.keys(e.changes ?? {}).flatMap((name) => LABELS[name] ?? [])
        return { ...base, title, icon, text: changed.length ? \`Değişen: \${changed.join(', ')}\` : '' }
      })
    },
  }
`
    : ''
}${
    customFields
      ? `  const custom: QueryHandlerRegistration<{ id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }> = {
    query: ${customFieldsQuery(c)},
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { pattern: ID })
      r.done()
      return id ? { id } : {}
    },
    async handle(input, ctx) {
      const definitions = await ctx.customFields.definitions(RESOURCE)
      if (!input.id) return { definitions, values: {} }
      await assertReadable(input.id, ctx)
      return { definitions, values: await ctx.customFields.values(RESOURCE, input.id) }
    },
  }
`
      : ''
  }  return [${[...(timeline ? ['timeline'] : []), ...(customFields ? ['custom'] : [])].join(', ')}]
}
`
}

// --- Kayıt ekranı -------------------------------------------------------------------------------

/** Controller: özel alan girdisi ve hataları */
export const customController = (c: EntityContext): string =>
  c.features.customFields
    ? `
/**
 * Formdan gelen \`custom[kod]\` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(${customFieldsQuery(c)}, {})
  if (!definitions.length) return undefined
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  return Object.fromEntries(
    definitions.map((d) => {
      const raw = body[d.code]
      if (d.type === 'multiselect') return [d.code, Array.isArray(raw) ? raw : raw ? [raw] : []]
      return [d.code, Array.isArray(raw) ? raw.at(-1) : (raw ?? null)]
    })
  )
}

async function customSection(ctx: HttpRequestContext, id: string | undefined, given: Record<string, unknown> | undefined, failure: FormFailure | undefined) {
  const { definitions, values } = await ctx.queries.ask(${customFieldsQuery(c)}, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}
`
    : ''

export const customView = (c: EntityContext): string =>
  c.features.customFields
    ? `
    @if(customFields.definitions.length)
      @component('ui::components/accordion', { title: 'Ek bilgiler', open: true })
        @!component('ui::components/custom_fields', { definitions: customFields.definitions, values: customFields.values, errors: customFields.errors, disabled: !editable })
      @end
    @end`
    : ''

/** Bağlı kayda göre dolan ya da zorunlu olan alanın ipucu */
export function linkHint(c: EntityContext, f: Field): string | undefined {
  for (const l of c.features.links) {
    if (l.copies.some((x) => x.field.name === f.name)) return `Boş bırakılırsa ${l.field.label.toLocaleLowerCase('tr-TR')} kaydından gelir`
    if (l.rules.some((x) => x.field.name === f.name)) return `Bazı ${l.field.label.toLocaleLowerCase('tr-TR')} seçimlerinde zorunlu`
  }
  return undefined
}

/** Liste, pano ve takvim arasındaki düğmeler; "yalnızca benimkiler" süzgeci. */
export function viewsController(c: EntityContext): string {
  const { owner, board, calendar } = c.features
  const filter =
    owner && (hasViews(c) || c.seeds?.length)
      ? `/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const ${c.camel}Mine = <T extends { readonly ${owner.name}: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.${owner.name} === ctx.userId) : rows
`
      : ''
  if (!hasViews(c)) return filter && `\n${filter}`
  return `
/** Listenin öbür görünümleri${owner ? '; pano ve takvimde "yalnızca benimkiler" süzgeci (listede görünüm seçicidedir)' : ''} */
export function ${c.camel}Views(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ${owner ? "ctx.query.mine === '1'" : 'false'}
  const href = (name: string, own: boolean) => \`\${ctx.url(\`\${PREFIX}.\${name}\`)}\${own ? '?mine=1' : ''}\`
  const views = [
    { name: 'index', text: 'Liste', icon: 'ti ti-list' },${board ? `\n    { name: 'board', text: ${q(board.label)}, icon: 'ti ti-layout-kanban' },` : ''}${calendar ? `\n    { name: 'calendar', text: ${q(calendar.label)}, icon: 'ti ti-calendar' },` : ''}
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),${owner ? "\n    ...(current === 'index' ? [] : [{ text: mine ? 'Tümünü göster' : 'Yalnızca benimkiler', icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }])," : ''}
  ]
}
${filter}`
}

// --- Pano ve takvim -----------------------------------------------------------------------------

/** Kartta ve takvimde gösterilen bağlantıların etiketleri */
function optionLoaders(c: EntityContext, fields: readonly Field[]) {
  const relations = [...new Map(fields.filter((f) => f.type === 'relation').map((f) => [c.relations[f.name]!.key, c.relations[f.name]!])).values()]
  return relations.map((r) => ({
    relation: r,
    load: r.module
      ? `readable(() => ctx.queries.ask(${choicesQuery(c)}, { source: ${q(relationName(r))} }))`
      : `readable(async () => (await ctx.queries.ask(${r.listQuery}, {})).map((d) => ({ value: d.id, label: ${r.labels.length > 1 ? `[${r.labels.map((l) => `d.${l}`).join(', ')}].filter(Boolean).join(' · ')` : `d.${r.labels[0]}`} || d.id })))`,
  }))
}

const READABLE = `
interface Option {
  readonly value: string
  readonly label: string
}
/** Bağlı kaydı görme izni olmayan kullanıcıda etiket boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
`

export function boardController(c: EntityContext): string {
  const b = c.features.board!
  const { owner } = c.features
  const link = b.link
  const M = machineName(c)
  const user = b.fields.find(isUser)
  const date = b.fields.find((f) => f.type === 'date')
  const rest = b.fields.filter((f) => f !== user && f !== date)
  const loaders = optionLoaders(c, b.fields)
  const varOf = (f: Field) => relationName(c.relations[f.name]!)
  const target = link ? c.relations[link.name]! : undefined
  const text = (f: Field) => {
    const v = `d.${f.name}`
    if (f.type === 'relation') return `labelOf(${varOf(f)}, ${v})`
    if (f.type === 'select') return `labelOf(${selectOptions(c, f)}, ${v})`
    if (f.type === 'bool') return `${v} ? ${q(f.label)} : ''`
    if (f.type === 'date') return `dmy(${v})`
    if (f.type === 'money' || f.type === 'decimal' || f.type === 'int') return `${v} === null ? '' : \`${f.label}: \${num(${f.type === 'int' ? `String(${v})` : v})}\``
    return v
  }
  const numeric = rest.some((f) => ['money', 'decimal', 'int'].includes(f.type))
  const dates = !!date || rest.some((f) => f.type === 'date')
  const labelled = b.fields.some((f) => f.type === 'relation' || f.type === 'select')
  const [key, title] = [keyField(c.fields), titleOf(c)]
  const amount = b.amount
  const states = b.states.length ? b.states : undefined
  const stageLabel = target ? (target.labels.length > 1 ? target.labels.at(-1)! : target.labels[0]!) : ''
  const own = [...new Set([...(target ? [target.listQuery] : []), ...loaders.flatMap((l) => (l.relation.module ? [] : [l.relation.listQuery]))])]
  const foreign = loaders.some((l) => l.relation.module)
  const relationLabels = loaders.length > 0
  const kernel = [...(relationLabels ? ['AuthorizationError'] : []), ...(link ? ['ValidationError'] : [])]
  return `/** ${c.module.name} · ${c.pluralLabel}: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
${kernel.length ? `import { ${kernel.join(', ')} } from '@atlas/kernel'\n` : ''}import { ${[...(date ? ['localDate'] : []), 'respond', ...(amount ? ['sumDecimals'] : []), ...(!link && hasAsks(c) ? ['type CommandDefinition'] : []), 'type HttpRequestContext', 'type HttpResponse'].join(', ')} } from '@atlas/sdk'
import {
  ${[
    `List${c.pluralPascal}`,
    ...own,
    ...(foreign ? [choicesQuery(c)] : []),
    ...(link ? [moveCommand(c)] : [`Get${c.pascal}`, M, ...c.machine!.transitions.map((t) => `${pascal(t.id)}${c.pascal}`)]),
    ...b.fields.filter((f) => f.type === 'select').map((f) => selectOptions(c, f)),
    // Soru soran düğmenin komut tipi satırlı belgede ayrıntı DTO'sunu döner.
    ...(!link && hasAsks(c) && c.lines ? [`type ${detailType(c)}`] : []),
    `type ${c.pascal}Dto`,
  ].join(',\n  ')},
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { ${[...(owner ? [`${c.camel}Mine`] : []), `${c.camel}Views`].join(', ')} } from './${c.name}.controller.ts'

const PREFIX = ${q(c.plural)}
${relationLabels ? READABLE.trimStart() : labelled ? 'interface Option {\n  readonly value: string\n  readonly label: string\n}\n' : ''}${labelled ? "const labelOf = (options: readonly Option[], value: string | null) => options.find((o) => o.value === value)?.label ?? ''\n" : ''}${dates ? "const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')\n" : ''}${
    amount || numeric ? `const num = (v: string${amount ? ', digits = 0' : ''}) => Number(v).toLocaleString('tr-TR', { ${amount ? 'minimumFractionDigits: digits, ' : ''}maximumFractionDigits: 2 })\n` : ''
  }${user ? "const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toLocaleUpperCase('tr-TR')).join('')\n" : ''}
export async function board(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all${target ? ', columns' : ''}, canCreate, canMove${loaders.map((l) => `, ${relationName(l.relation)}`).join('')}] = await Promise.all([
    ctx.queries.ask(List${c.pluralPascal}, {}),${target ? `\n    ctx.queries.ask(${target.listQuery}, {}),` : ''}
    ctx.can(${q(perm(c, 'create'))}),
    ${link ? `ctx.can(${q(perm(c, 'update'))})` : `Promise.all(${M}.transitions.map((t) => ctx.can(\`${c.module.id}.${c.name}.\${t.id}\`))).then((x) => x.some(Boolean))`},${loaders.map((l) => `\n    ${l.load},`).join('')}
  ])
  const rows = ${owner ? `${c.camel}Mine(ctx, all)` : 'all'}${states && link ? `.filter((d) => [${states.map(q).join(', ')}].includes(d.status))` : ''}${date ? '\n  const today = localDate(new Date())' : ''}
  const card = (d: ${c.pascal}Dto) => ({
    id: d.id,
    code: ${key ? `d.${key.name}` : "''"} || ' ',
    title: ${title ? `d.${title.name}` : q(c.label)},
    href: ctx.url(\`\${PREFIX}.show\`, { id: d.id }),${rest.length ? `\n    subtitle: [${rest.map(text).join(', ')}].filter(Boolean).join(' · '),` : ''}${amount ? `\n    amount: d.${amount.name} ?? '0',\n    amountLabel: d.${amount.name} === null ? '' : num(String(d.${amount.name}), ${amount.type === 'money' ? 2 : 0}),` : ''}${user ? `\n    ownerName: labelOf(${varOf(user)}, d.${user.name}),\n    initials: initials(labelOf(${varOf(user)}, d.${user.name})),` : ''}${date ? `\n    dateLabel: dmy(d.${date.name}),\n    isOverdue: !!d.${date.name} && d.${date.name} < today,` : ''}${user || date ? '' : '\n    hideFooter: true,'}
  })
  const column = (id: string, title: string, list: readonly ${c.pascal}Dto[]) => ({
    id,
    title,
    items: list.map(card),${amount ? `\n    totalLabel: num(sumDecimals(list.map((d) => d.${amount.name})), ${amount.type === 'money' ? 2 : 0}),\n    digits: ${amount.type === 'money' ? 2 : 0},` : ''}
  })
${
  link
    ? `  const known = new Set(columns.map((s) => s.id))
  const rest = rows.filter((d) => !d.${link.name} || !known.has(d.${link.name}))
  return respond.view(${q(`${c.module.id}::${c.plural}/board`)}, {
    columns: [
      ...(rest.length ? [column('', 'Belirtilmemiş', rest)] : []),
      ...${b.order ? `[...columns].sort((a, b) => ${target!.readable.find((l) => l.path === b.order)!.shape.kind === 'number' ? `(a.${b.order} ?? 0) - (b.${b.order} ?? 0)` : `String(a.${b.order}).localeCompare(String(b.${b.order}), 'tr')`})` : 'columns'}.map((s) => column(s.id, s.${stageLabel}, rows.filter((d) => d.${link.name} === s.id))),
    ],`
    : `  return respond.view(${q(`${c.module.id}::${c.plural}/board`)}, {
    columns: ${M}.states${states ? `.filter((s) => ([${states.map(q).join(', ')}] as string[]).includes(s.id))` : ''}.map((s) => column(s.id, s.label, rows.filter((d) => d.status === s.id))),`
}
    count: rows.length,
    canCreate,
    views: ${c.camel}Views(ctx, 'board'),
    links: { create: ctx.url(\`\${PREFIX}.new\`), move: canMove ? ctx.url(\`\${PREFIX}.board\`).replace(/board$/, ':id/move') : '' },
  })
}

const refused = (f: FormFailure): HttpResponse =>
  respond.json({ error: { message: f.message, fields: f.fields } }, 422)

/** Sürüklenen kart: reddedilirse kart eski sütununa döner ve neden gösterilir. */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
${
  link
    ? `    await ctx.commands.dispatch(${moveCommand(c)}, { id: ctx.params.id!, ${link.name}: String(ctx.body.${link.name} ?? '') })`
    : `    const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })
    // Sütun değiştirmek, iki durum arasındaki düğmeye basmaktır.
    const step = ${M}.transitions.find((t) => t.to === ctx.body.status && (t.from as readonly string[]).includes(record.status))
    if (!step) return refused({ message: 'Kayıt bu iki durum arasında doğrudan taşınamaz.', fields: {} })${hasAsks(c) ? `
    if ([${askingSteps(c).map((t) => q(t.id)).join(', ')}].includes(step.id)) return refused({ message: \`"\${step.label}" bilgi ister; kaydı açıp düğmeyi kullanın.\`, fields: {} })` : ''}
    const moved = await ctx.commands.dispatch(TRANSITIONS[step.id], { id: record.id, version: record.version })`
}
    return respond.json({ ok: true${link ? '' : ', column: moved.status'} })
  } catch (error) {
    ${link ? "// Genel form iletisi yerine hangi alanların eksik olduğu söylenir.\n    if (error instanceof ValidationError && error.message !== 'Geçersiz girdi') return refused({ ...formFailure(error), message: error.message })\n    " : ''}return refused(formFailure(error))
  }
}
${link ? '' : `\n${transitionsTable(c)}\n`}`
}

const viewHead = (c: EntityContext, label: string) => `  @!component('ui::components/action_pane', {
    tabs: [{ label: ${q(label)}, active: true }],
    groups: [...(canCreate ? [{ caption: 'Kayıt', items: [{ text: ${q(`Yeni ${c.label.charAt(0).toLocaleLowerCase('tr-TR')}${c.label.slice(1)}`)}, icon: 'ti ti-plus', variant: 'primary', href: links.create }] }] : []), { caption: 'Görünüm', items: views }]
  })`

export const boardView = (c: EntityContext): string => {
  const b = c.features.board!
  return `{{-- ${c.module.name} · ${c.pluralLabel} panosu (üreten: atlas make:entity) --}}
@component('ui::components/layout')
${viewHead(c, b.label)}
  @!component('ui::components/page_header', { title: ${q(b.label)}, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)} }, { label: ${q(b.label)} }], meta: [{ text: count + ' kayıt' }] })
  @if(columns.length)
    @!component('ui::components/kanban_board', { id: ${q(`${c.plural}-board`)}, columns: columns, moveUrlTemplate: links.move, moveField: ${q(b.link?.name ?? 'status')} })
  @else
    @!component('ui::components/empty_state', { icon: 'ti ti-layout-kanban', title: 'Pano için sütun yok', description: ${q(b.link ? `Önce ${b.link.label.toLocaleLowerCase('tr-TR')} kaydı ekleyin.` : 'Kaydın durumları panoda görünmüyor.')} })
  @end
@end
`
}

export function calendarController(c: EntityContext): string {
  const cal = c.features.calendar!
  const { owner } = c.features
  const title = titleOf(c)
  const select = c.fields.find((f) => f.type === 'select')
  return `/** ${c.module.name} · ${c.pluralLabel}: takvim ekranı (üreten: atlas make:entity). */
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { List${c.pluralPascal}${c.machine ? `, ${machineName(c)}` : ''}${select ? `, ${selectOptions(c, select)}` : ''} } from '../../../contracts/index.ts'
import { ${[...(owner ? [`${c.camel}Mine`] : []), `${c.camel}Views`].join(', ')} } from './${c.name}.controller.ts'

const PREFIX = ${q(c.plural)}
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate] = await Promise.all([ctx.queries.ask(List${c.pluralPascal}, {}), ctx.can(${q(perm(c, 'create'))})])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = ${owner ? `${c.camel}Mine(ctx, all)` : 'all'}.filter((d) => !!d.${cal.field.name} && d.${cal.field.name} >= days[0]! && d.${cal.field.name} <= days.at(-1)!)
  const href = (m: string) => \`\${ctx.url(\`\${PREFIX}.calendar\`)}?month=\${m}${owner ? "${ctx.query.mine === '1' ? '&mine=1' : ''}" : ''}\`
  return respond.view(${q(`${c.module.id}::${c.plural}/calendar`)}, {
    month,
    days,
    today,
    items: rows.map((d) => ({
      date: d.${cal.field.name},
      title: ${title ? `d.${title.name}` : q(c.label)},
      href: ctx.url(\`\${PREFIX}.show\`, { id: d.id }),${select ? `\n      tag: ${selectOptions(c, select)}.find((o) => o.value === d.${select.name})?.label ?? '',` : ''}${c.machine ? `\n      // İlk durumdan çıkan kayıt soluk görünür.\n      done: d.status !== ${machineName(c)}.initial,` : ''}
    })),
    count: rows.filter((d) => d.${cal.field.name}!.startsWith(month)).length,
    canCreate,
    views: ${c.camel}Views(ctx, 'calendar'),
    links: { create: ctx.url(\`\${PREFIX}.new\`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
`
}

export const calendarView = (c: EntityContext): string => `{{-- ${c.module.name} · ${c.pluralLabel} takvimi (üreten: atlas make:entity) --}}
@component('ui::components/layout')
${viewHead(c, c.features.calendar!.label)}
  @!component('ui::components/page_header', { title: ${q(c.features.calendar!.label)}, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)} }, { label: ${q(c.features.calendar!.label)} }], meta: [{ text: count + ' kayıt' }] })
  @!component('ui::components/calendar', { month: month, days: days, today: today, items: items, previous: links.previous, next: links.next, todayHref: links.today })
@end
`
