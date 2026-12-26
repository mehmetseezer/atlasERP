/**
 * Kayıt şablonlarının ortak bağlamı ve üretilen koddaki adlar; index.ts (kayıt), lines.ts (satırlar) ve
 * access.ts (modüller arası erişim) buradan okur.
 */
import type { Access } from '../../src/access.ts'
import { indexColumn, isTextual, type Field } from '../../src/fields.ts'
import type { Lines } from '../../src/lines.ts'
import type { Machine } from '../../src/machine.ts'
import { pascal, q, snake } from '../../src/naming.ts'
import type { Relation } from '../../src/relations.ts'
import type { Design } from '../../src/design.ts'
import type { Features } from '../../src/features.ts'
import type { Condition, Rules, SetValue } from '../../src/rules.ts'
import type { Output } from '../../src/reports.ts'

export interface EntityContext {
  readonly module: { readonly id: string; readonly name: string }
  /** kebab: stock-level */
  readonly name: string
  readonly pascal: string
  readonly camel: string
  /** kebab çoğul: stock-levels (rota ve görünüm klasörü) */
  readonly plural: string
  readonly pluralPascal: string
  readonly pluralCamel: string
  /** Türkçe tekil ve çoğul etiket: "Depo", "Depolar" */
  readonly label: string
  readonly pluralLabel: string
  readonly table: string
  readonly icon: string
  readonly fields: readonly Field[]
  /** Durum makinesi (--states/--transitions); yoksa kayıt durumsuzdur. */
  readonly machine?: Machine
  /** Alan adına göre çözülmüş kayıt bağlantıları (relation alanları) */
  readonly relations: Readonly<Record<string, Relation>>
  /** Modülle gelen hazır kayıtlar: alan adı → değer; koda göre bir kez eklenir */
  readonly seeds?: ReadonlyArray<Readonly<Record<string, string>>>
  /** Satırlı belge; satır dosyaları lines.ts şablonundan gelir. */
  readonly lines?: LinesContext
  /** Başka modüllerle ilişkisi; dosyaları access.ts şablonundan gelir. */
  readonly access: Access
  /** Dışa aktarma ve raporlar; dosyaları reports.ts şablonundan gelir. */
  readonly output: Output
  /** Olay, bildirim, pano gibi kendi yetenekleri; dosyaları features.ts şablonundan gelir. */
  readonly features: Features
  /** Başlık, liste, benzersizlik ve kopyalama (design.ts) */
  readonly design: Design
  /** Kaydederken denetlenen kontroller, düğmenin koşulları ve doldurduğu alanlar (rules.ts) */
  readonly rules: Rules
}

/** `entity`: satır tablosunun adları ve alanları (order → order-line). */
export interface LinesContext extends Lines {
  readonly entity: EntityContext
}

/** Kayıt sorgusu ve komutların döndürdüğü tür: satırlı belgede satırlarıyla birlikte. */
export const detailType = (c: EntityContext) => `${c.pascal}${c.lines ? 'Detail' : ''}Dto`
/** Oluştur ve güncelle girdisi: satırlı belgede satırlarıyla birlikte. */
export const commandInput = (c: EntityContext) => `${c.pascal}${c.lines ? 'Document' : ''}Input`
// --- Düğmenin sorduğu bilgiler (transitions[].ask) ----------------------------------------------

/** Düğmenin iletişim kutusundaki alanlar; zorunluluk düğmenindir. */
export const asksOf = (c: EntityContext, id: string): Field[] =>
  (c.machine?.transitions.find((t) => t.id === id)?.ask ?? []).map((a) => {
    const { default: _default, readOnly: _readOnly, ...field } = c.fields.find((f) => f.name === a.field)!
    return { ...field, required: a.required === true }
  })
export const askingSteps = (c: EntityContext) => (c.machine?.transitions ?? []).filter((t) => t.ask?.length)
export const hasAsks = (c: EntityContext) => askingSteps(c).length > 0
export const askedFields = (c: EntityContext): Field[] => [
  ...new Map(askingSteps(c).flatMap((t) => asksOf(c, t.id)).map((f) => [f.name, f])).values(),
]
/** Geçiş komutunun TS adı: ActivateWarehouse */
export const transitionCommand = (c: EntityContext, id: string) => `${pascal(id)}${c.pascal}`
/** Süreç düğmelerinin komutları; bilgi isteyen düğme varsa ortak girdi türüyle yazılır. */
export function transitionsTable(c: EntityContext): string {
  const type = `: Readonly<Record<(typeof ${machineName(c)}.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, ${detailType(c)}>>>`
  return `const TRANSITIONS${hasAsks(c) ? type : ''} = {
${c.machine!.transitions.map((t) => `  ${q(t.id)}: ${transitionCommand(c, t.id)},`).join('\n')}
}${hasAsks(c) ? '' : ' as const'}`
}
/** Bağlı kaydın varlığı denetlenen alanlar: formda ya da düğmede kullanıcı seçer */
export const checkedRelations = (c: EntityContext) => {
  const asked = new Set(askedFields(c).map((f) => f.name))
  return relationFields(c).filter((f) => !f.readOnly || asked.has(f.name))
}
export const readOnlyFields = (c: EntityContext) => c.fields.filter((f) => f.readOnly)

// --- Gizli alanlar (secret) ----------------------------------------------------------------------

export const secretFields = (c: EntityContext) => c.fields.filter((f) => f.type === 'secret')
/** Açık değerleri döndüren komut ve sonucu: RevealCustomer, CustomerSecrets */
export const revealCommand = (c: EntityContext) => `Reveal${c.pascal}`
export const secretsType = (c: EntityContext) => `${c.pascal}Secrets`
/** infrastructure/tables.ts: tablonun şifreli kolonları */
export function tableOptions(c: EntityContext): string {
  const columns = secretFields(c).map((f) => `${f.column}: ${indexColumn(f) ? `{ index: ${q(indexColumn(f)!)} }` : '{}'}`)
  return columns.length ? `, { sealed: { ${columns.join(', ')} } }` : ''
}

// --- İzne bağlı alanlar (permission) ------------------------------------------------------------

export const guardedFields = (c: EntityContext) => c.fields.filter((f) => f.permission)
export const hasGuarded = (c: EntityContext) => guardedFields(c).length > 0
/** Kullanıcının göremediği alanları boşaltan işlev: kayıt döndüren her sorgu ve komut sonucu buradan geçer. */
export const shownName = (c: EntityContext) => `shown${c.pascal}`
/** `.map(toClaim)` sonrasına eklenir */
export const mapShown = (c: EntityContext): string => (hasGuarded(c) ? `.map(await ${shownName(c)}(ctx))` : '')
/** Controller: ekranda yer almayan alanlar */
export const withheldName = (c: EntityContext) => `withheld${c.pascal}`

/** Satırdan belgeye kolon: order_id */
export const parentColumn = (c: EntityContext) => `${snake(c.name)}_id`
export const totalsOf = (c: EntityContext) => c.lines?.totals ?? []

export const numberField = (c: EntityContext) => c.fields.find((f) => f.type === 'number')
/** Numara serisinin TS adı: TicketSequence */
export const sequenceName = (c: EntityContext) => `${c.pascal}Sequence`
export const seedsName = (c: EntityContext) => `Default${c.pluralPascal}`

export const selects = (c: EntityContext) => c.fields.filter((f) => f.type === 'select')
export const relationFields = (c: EntityContext) => c.fields.filter((f) => f.type === 'relation')
/** Seçim listesinin TS adları: TransferKind, TransferKindOptions */
export const selectType = (c: EntityContext, f: Field) => `${c.pascal}${pascal(f.name)}`
export const selectOptions = (c: EntityContext, f: Field) => `${selectType(c, f)}Options`
/** Aynı kaydı gösteren alanlar tek listeyi paylaşır (fromWarehouseId, toWarehouseId). */
export const relationTargets = (c: EntityContext, fields = relationFields(c)): Relation[] => [
  ...new Map(fields.map((f) => [c.relations[f.name]!.key, c.relations[f.name]!])).values(),
]
export const relationName = (r: Relation) => r.key.replace(/[.-](\w)/g, (_m, ch: string) => ch.toUpperCase())
/** Controller'daki değişken: warehouseChoices (ekran değişkenleriyle çakışmaz) */
export const relationVar = (r: Relation) => `${relationName(r)}Choices`
export const contractsPackage = (module: string) => `@atlas/addon-${module}/contracts`
/** Başka modülün sorgusu, kayıt adlarıyla karışmasın diye modül adıyla alınır: ContactsListPartners */
export const queryName = (r: Pick<Relation, 'module'>, name: string) => (r.module ? `${pascal(r.module)}${name}` : name)
/** `import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'` satırları */
export function foreignImports(relations: readonly Relation[], nameOf: (r: Relation) => string): string[] {
  const byModule = new Map<string, string[]>()
  for (const r of relations)
    if (r.module)
      byModule.set(r.module, [...(byModule.get(r.module) ?? []), `${nameOf(r)} as ${queryName(r, nameOf(r))}`])
  return [...byModule].map(([m, names]) => `import { ${names.sort().join(', ')} } from ${q(contractsPackage(m))}`)
}
export const machineName = (c: EntityContext) => `${c.pascal}Machine`

/** İlk durum dışında düzenlenen durumlar */
export const editableStates = (c: EntityContext) => (c.machine?.states ?? []).flatMap((s) => (s.editable ? [s.id] : []))
export const hasRequired = (c: EntityContext) => !!c.machine?.transitions.some((t) => t.requireFields?.length)

export const missingName = (c: EntityContext) => `missing${c.pascal}Fields`

/** application/<kayıt>.ts: düğmeden önce dolu olması gereken alanlar. */
export const requiredFields = (c: EntityContext): string =>
  hasRequired(c)
    ? `/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof ${machineName(c)}.transitions)[number]['id'], ReadonlyArray<readonly [keyof ${c.pascal}Row, string]>>> = {
${c
  .machine!.transitions.filter((t) => t.requireFields?.length)
  .map((t) => `  ${q(t.id)}: [${t.requireFields!.map((name) => c.fields.find((f) => f.name === name)!).map((f) => `[${q(f.column)}, ${q(f.label)}]`).join(', ')}],`)
  .join('\n')}
}
/** Düğme için doldurulması gereken alanların adları */
export const ${missingName(c)} = (row: ${c.pascal}Row, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: ${c.pascal}Row, id: keyof typeof REQUIRED) {
  const missing = ${missingName(c)}(row, id)
  if (missing.length) throw new ValidationError(\`Önce şu alanları doldurup kaydedin: \${missing.join(', ')}.\`, [])
}

`
    : ''

// --- Alanlar arası kurallar (rules.ts) ------------------------------------------------------------

export const hasChecks = (c: EntityContext) => c.rules.checks.length > 0
export const hasConditions = (c: EntityContext) => c.rules.steps.some((s) => s.conditions.length)
export const hasSets = (c: EntityContext) => c.rules.steps.some((s) => s.set.length)
/** Düğme kaydın alanlarını değiştiriyor: kontroller geçişte de çalışır */
export const checksOnStep = (c: EntityContext) => hasChecks(c) && (hasAsks(c) || hasSets(c))

const ruleText = (r: Condition): string =>
  `{ ${[
    `column: ${q(r.field.column)}`,
    `path: ${q(r.field.name)}`,
    `op: ${q(r.op)}`,
    ...(['int', 'decimal', 'money'].includes(r.field.type) ? ['numeric: true'] : []),
    ...(r.other ? [`other: ${q(r.other.column)}`] : []),
    ...(r.value !== undefined ? [`value: ${q(r.value)}`] : []),
    ...(r.when ? [`when: { column: ${q(r.when.field.column)}, values: [${r.when.values.map(q).join(', ')}] }`] : []),
    `message: ${q(r.message)}`,
  ].join(', ')} }`

function setText(f: Field, v: SetValue): string {
  if (v.kind === 'today') return 'localDate(ctx.now())'
  if (v.kind === 'me') return 'ctx.principal?.userId ?? null'
  if (v.kind === 'field') return `row.${v.from.column}`
  if (f.type === 'bool') return v.text === 'true' ? '1' : '0'
  if (v.text === '') return isTextual(f) ? "''" : 'null'
  return f.type === 'int' ? v.text : q(v.text)
}

/** application/<kayıt>.ts: kontroller, düğme koşulları ve düğmenin yazdığı değerler. */
export function ruleHelpers(c: EntityContext): string {
  const { checks, steps } = c.rules
  const step = c.machine ? `(typeof ${machineName(c)}.transitions)[number]['id']` : ''
  const conditions = steps.filter((s) => s.conditions.length)
  const sets = steps.filter((s) => s.set.length)
  const usesRow = sets.some((s) => s.set.some((x) => x.value.kind === 'field'))
  return [
    ...(checks.length
      ? [
          `/** Kaydederken denetlenen kontroller; karşılaştırılan değerlerden biri boşsa kontrol atlanır. */
const CHECKS: ReadonlyArray<RecordRule<keyof ${c.pascal}Row>> = [
${checks.map((r) => `  ${ruleText(r)},`).join('\n')}
]
function assertChecks(row: ${c.pascal}Row, ctx: HandlerContext) {
  const issues = brokenRules(CHECKS, row, { today: localDate(ctx.now()), skipBlank: true })
  if (issues.length) throw new ValidationError(issues.map((i) => i.message).join(' '), issues)
}`,
        ]
      : []),
    ...(conditions.length
      ? [
          `/** Düğmenin çalışması için sağlanması gereken koşullar */
const CONDITIONS: Partial<Record<${step}, ReadonlyArray<RecordRule<keyof ${c.pascal}Row>>>> = {
${conditions.map((s) => `  ${q(s.transition)}: [\n${s.conditions.map((r) => `    ${ruleText(r)},`).join('\n')}\n  ],`).join('\n')}
}
function assertReady(row: ${c.pascal}Row, id: ${step}, ctx: HandlerContext) {
  const broken = brokenRules(CONDITIONS[id] ?? [], row, { today: localDate(ctx.now()) })
  if (broken.length) throw new ValidationError(broken.map((i) => i.message).join(' '), [])
}`,
        ]
      : []),
    ...(sets.length
      ? [
          `/** Düğmenin durumla birlikte kayda yazdığı değerler */
const SETS: Partial<Record<${step}, (ctx: HandlerContext${usesRow ? `, row: ${c.pascal}Row` : ''}) => Partial<${c.pascal}Row>>> = {
${sets.map((s) => `  ${q(s.transition)}: (${s.set.some((x) => ['today', 'me'].includes(x.value.kind)) || usesRow ? (s.set.some((x) => ['today', 'me'].includes(x.value.kind)) ? 'ctx' : '_ctx') : ''}${s.set.some((x) => x.value.kind === 'field') ? ', row' : ''}) => ({ ${s.set.map((x) => `${x.field.column}: ${setText(x.field, x.value)}`).join(', ')} }),`).join('\n')}
}`,
        ]
      : []),
  ]
    .map((s) => `\n${s}\n`)
    .join('')
}
/** `...SETS[id]?.(ctx, row), ` */
export const setSpread = (c: EntityContext, row: string): string =>
  hasSets(c) ? `...SETS[id]?.(ctx${c.rules.steps.some((s) => s.set.some((x) => x.value.kind === 'field')) ? `, ${row}` : ''}), ` : ''
/** SDK'dan alınan adlar */
export const ruleImports = (c: EntityContext): string[] => [
  ...(hasChecks(c) || hasConditions(c) ? ['brokenRules', 'type RecordRule'] : []),
  ...(hasChecks(c) || hasConditions(c) || c.rules.steps.some((s) => s.set.some((x) => x.value.kind === 'today')) ? ['localDate'] : []),
]

// --- Kaydın kendi yetenekleri (features.ts): kaydı okuyan ve yazan bütün şablonların ortak satırları ---

export const hasSignals = (c: EntityContext) => c.features.publishes.length + c.features.notifies.length > 0
/** Kaydetmeden sonra eski ve yeni hâl karşılaştırılıyor */
export const hasAfter = (c: EntityContext) => hasSignals(c) || c.features.timeline
export const visibleName = (c: EntityContext) => `visible${c.pascal}`
export const signalName = (c: EntityContext) => `signal${c.pascal}`
export const changesName = (c: EntityContext) => `${c.camel}Changes`
/** Ekip kuralında kullanıcının ekiplerini veren port ve ona işleyicilerden geçen değişken */
export const teamsType = (c: EntityContext) => `${c.pascal}Teams`
export const teamsParam = (c: EntityContext): string => (c.features.team ? `, teams: ${teamsType(c)}` : '')
export const teamsArg = (c: EntityContext): string => (c.features.team ? ', teams' : '')
/** Görünürlük işlevini içe aktaran dosyanın aldığı ek tür */
export const teamsImport = (c: EntityContext): string => (c.features.team ? `type ${teamsType(c)}, ` : '')
/** Kaydı döndüren satırdaki görünürlük koşulu: `row` başkasınınsa kayıt yokmuş gibi davranılır. */
export const hidden = (c: EntityContext, row: string, ctx = 'ctx'): string => (c.features.owner ? ` || !(await ${visibleName(c)}(${ctx}${teamsArg(c)}))(${row})` : '')
export const visibleRows = (c: EntityContext, rows: string): string => (c.features.owner ? `(${rows}).filter(await ${visibleName(c)}(ctx${teamsArg(c)}))` : rows)

/** Kaydedilen satırın audit farkı ve sinyali; `after` ve `before` satır ifadeleridir. */
export function afterSave(c: EntityContext, on: string, after: string, before: string | undefined, indent: string, id = `${after}.id`, ctx = 'ctx'): string {
  const lines = [
    `${ctx}.audit.resource(RESOURCE, ${id}${c.features.timeline && before ? `, ${changesName(c)}(${before}, ${after})` : ''})`,
    ...(hasSignals(c) ? [`await ${signalName(c)}(${ctx}, ${on}, to${c.pascal}(${after})${before ? `, to${c.pascal}(${before})` : ''})`] : []),
  ]
  return lines.map((l) => `\n${indent}${l}`).join('')
}
