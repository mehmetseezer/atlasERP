/**
 * Modüller arası erişim şablonları (Modül Kitapçığı 01 · Bağımlılık haritası). Başka modülün contracts/
 * klasörünü yalnızca infrastructure/adapters/ import eder (Mimari Kitapçık 4.4); ekran ve uygulama katmanı
 * modülün kendi sorgusunu, komutunu ya da burada tanımlanan arayüzü görür.
 *
 *   links    bağlı kayıtların seçim listesi ve gösterilen alanları
 *   actions  düğmenin onay talebi ve başka modüldeki komutu
 *   events   olay ve onay sonucu tüketicileri
 *   panels   kayıtların başka modülün ekranındaki paneli
 */
import type { Listener } from '../../src/access.ts'
import { openFields, type Field } from '../../src/fields.ts'
import { q } from '../../src/naming.ts'
import { APPROVAL_PENDING } from '../../src/machine.ts'
import {
  changesName,
  contractsPackage,
  detailType,
  hasAfter,
  hasAsks,
  hasRequired,
  hasSignals,
  hidden,
  missingName,
  machineName,
  queryName,
  relationName,
  relationTargets,
  selectOptions,
  checksOnStep,
  hasConditions,
  setSpread,
  signalName,
  teamsImport,
  teamsParam,
  visibleName,
  visibleRows,
  type EntityContext,
} from './context.ts'

// --- Hangi parça üretilir ----------------------------------------------------------------------

/** Başlıktaki ve satırlardaki başka modül bağlantıları; her hedef bir kez. */
export const foreignTargets = (c: EntityContext) =>
  [...new Map([...relationTargets(c), ...(c.lines ? relationTargets(c.lines.entity) : [])].map((r) => [r.key, r])).values()].filter((r) => r.module)
export const hasChoices = (c: EntityContext) => foreignTargets(c).length > 0
export const hasLookups = (c: EntityContext) => c.access.lookups.length > 0
export const hasLinks = (c: EntityContext) => hasChoices(c) || hasLookups(c)
export const hasApproval = (c: EntityContext) => c.access.approvals.length > 0
/** Düğme başka modüle iş yaptırıyor: ortak adım işlevi bu arayüzü alır. */
export const hasActions = (c: EntityContext) => hasApproval(c) || c.access.calls.length > 0
const eventUpdates = (c: EntityContext) => c.access.listeners.some((l) => l.action === 'update')
const eventSteps = (c: EntityContext) => c.access.listeners.some((l) => l.transition)
export const hasEvents = (c: EntityContext) => hasApproval(c) || c.access.listeners.length > 0
/** Olayların iç komutları; yalnızca yeni kayıt açan dinleyici Create komutunu kullanır. */
export const hasEventCommands = (c: EntityContext) => hasApproval(c) || eventUpdates(c)
/** Düğme ile olay aynı geçişi çalıştırıyorsa adım tek işlevde toplanır. */
export const hasStep = (c: EntityContext) => hasActions(c) || eventSteps(c)
/** Olay komutları ortak adım işlevini kullanıyor */
export const hasSteppedEvents = (c: EntityContext) => hasApproval(c) || eventSteps(c)
export const hasPanels = (c: EntityContext) => c.access.panels.length > 0

export const choicesQuery = (c: EntityContext) => `List${c.pascal}LinkChoices`
export const linkedQuery = (c: EntityContext) => `Get${c.pascal}Linked`
export const panelSlotName = (c: EntityContext) => `${c.pascal}Panel`
const transitionType = (c: EntityContext) => `${c.pascal}TransitionId`
const lineRow = (c: EntityContext) => `${c.lines!.entity.pascal}Row`

/** Birden çok modülden aynı adla gelen sözleşme, modül adıyla ayrılır: FinanceInvoicePostedV1 */
const alias = (c: EntityContext, module: string, name: string) => {
  if (module === c.module.id) return name
  return name.startsWith('parse') ? `parse${queryName({ module }, name.slice(5))}` : queryName({ module }, name)
}
function contractImports(c: EntityContext, items: ReadonlyArray<{ readonly module: string; readonly name: string }>): string[] {
  const modules = [...new Set(items.map((i) => i.module))]
  return modules.map((m) => {
    const names = [...new Set(items.filter((i) => i.module === m).map((i) => i.name))].sort()
    return m === c.module.id
      ? `import { ${names.join(', ')} } from '../../contracts/index.ts'`
      : `import { ${names.map((n) => `${n} as ${alias(c, m, n)}`).join(', ')} } from ${q(contractsPackage(m))}`
  })
}

// --- Sözleşmeye eklenenler ----------------------------------------------------------------------

export function accessContracts(c: EntityContext): string {
  const read = `/** İzin: ${c.module.id}.${c.name}.read.`
  return [
    ...(hasChoices(c)
      ? [
          `${read} Başka modüldeki bağlı kayıtların seçim listesi. */
export const ${choicesQuery(c)} = defineQuery<
  { readonly source: ${foreignTargets(c).map((r) => q(relationName(r))).join(' | ')} },
  Array<{ readonly value: string; readonly label: string }>
>(${q(`${c.module.id}.list-${c.name}-link-choices.v1`)})`,
        ]
      : []),
    ...(hasLookups(c)
      ? [
          `${read} Bağlı kayıtlardan okunan bilgiler; görme izni olmayan bağlantı atlanır. */
export const ${linkedQuery(c)} = defineQuery<{ readonly id: string }, Array<{ readonly label: string; readonly value: string }>>(
  ${q(`${c.module.id}.get-${c.name}-linked.v1`)}
)`,
        ]
      : []),
    ...(c.access.panelSlot
      ? [
          `/** ${c.label} ekranında başka modüllerin paneli. */
export const ${panelSlotName(c)} = definePanelSlot<{ readonly ${c.camel}Id: string${c.machine ? '; readonly status: string' : ''} }>(
  ${q(`${c.module.id}.${c.name}-panel`)}
)`,
        ]
      : []),
  ]
    .map((s) => `${s}\n`)
    .join('')
}

// --- Bağlı kayıtlar (links) ---------------------------------------------------------------------

export function linksApplication(c: EntityContext): string {
  const [choices, lookups] = [hasChoices(c), hasLookups(c)]
  const kernel = lookups ? "import { NotFoundError } from '@atlas/kernel'\n" : ''
  return `/**
 * ${c.pluralLabel}: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/${c.name}-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
${kernel}import { ${lookups ? 'ID, ' : ''}InputReader, type QueryHandlerRegistration${lookups ? ', type ScopedTable' : ''} } from '@atlas/sdk'
import { ${[...(lookups ? [linkedQuery(c)] : []), ...(choices ? [choicesQuery(c)] : [])].join(', ')} } from '../contracts/index.ts'
${lookups ? (c.features.owner ? `import { ${visibleName(c)}, ${teamsImport(c)}type ${c.pascal}Row } from './${c.name}.ts'\n` : `import type { ${c.pascal}Row } from './${c.name}.ts'\n`) : ''}
${
  choices
    ? `export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ${c.pascal}LinkSource = ${foreignTargets(c).map((r) => q(relationName(r))).join(' | ')}
`
    : ''
}export interface ${c.pascal}Links {
${[
  ...(choices ? [`  readonly choices: Readonly<Record<${c.pascal}LinkSource, () => Promise<LinkOption[]>>>`] : []),
  ...(lookups ? [`  linked(row: ${c.pascal}Row): Promise<Array<{ label: string; value: string }>>`] : []),
].join('\n')}
}

const READ = { permission: ${q(`${c.module.id}.${c.name}.read`)} } as const

export function ${c.camel}LinkQueryHandlers(${lookups ? `table: ScopedTable<${c.pascal}Row>, ` : ''}links: ${c.pascal}Links${lookups ? teamsParam(c) : ''}) {
${
  choices
    ? `  const choices: QueryHandlerRegistration<{ source: ${c.pascal}LinkSource }, LinkOption[]> = {
    query: ${choicesQuery(c)},
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(${foreignTargets(c).map(relationName).join('|')})$/ }) ?? ''
      r.done()
      return { source: source as ${c.pascal}LinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
`
    : ''
}${
    lookups
      ? `  const linked: QueryHandlerRegistration<{ id: string }, Array<{ label: string; value: string }>> = {
    query: ${linkedQuery(c)},
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input${c.features.owner ? ', ctx' : ''}) {
      const row = await table.findOne({ id: input.id })
      if (!row${hidden(c, 'row')}) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})
      return links.linked(row)
    },
  }
`
      : ''
  }  return [${[...(choices ? ['choices'] : []), ...(lookups ? ['linked'] : [])].join(', ')}]
}
`
}

export function linksAdapter(c: EntityContext): string {
  const targets = foreignTargets(c)
  const { lookups } = c.access
  const byField = [...Map.groupBy(lookups, (l) => l.field.name).values()]
  const own = [...new Set(lookups.flatMap((l) => (l.relation.module ? [] : [l.relation.getQuery!])))]
  const gets = byField.map(([l]) => l!.relation).filter((r) => r.module)
  const imports = contractImports(c, [
    ...targets.map((r) => ({ module: r.module!, name: r.listQuery })),
    ...gets.map((r) => ({ module: r.module!, name: r.getQuery! })),
    ...own.map((name) => ({ module: c.module.id, name })),
  ])
  const labelOf = (labels: readonly string[]) =>
    labels.length > 1 ? `[${labels.map((l) => `d.${l}`).join(', ')}].filter(Boolean).join(' · ')` : `d.${labels[0]}`
  return `/** ${c.pluralLabel}: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
${lookups.length ? "import { AuthorizationError, NotFoundError } from '@atlas/kernel'\n" : ''}import type { QueryBus } from '@atlas/sdk'
${imports.join('\n')}
import type { ${c.pascal}Links } from '../../application/${c.name}-links.ts'
${
  lookups.length
    ? `
/** Görme izni olmayan ya da silinmiş bağlı kayıt atlanır. */
async function optional<T>(load: () => Promise<T>): Promise<T | undefined> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError) return undefined
    throw error
  }
}

function text(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır'
  const s = String(value)
  // Ondalık değerler sözleşmelerde metindir: 1250.50
  if (/^-?\\d+\\.\\d+$/.test(s)) return Number(s).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
  return /^\\d{4}-\\d{2}-\\d{2}$/.test(s) ? s.split('-').reverse().join('.') : s
}
`
    : ''
}
export const ${c.camel}Links = (bus: () => QueryBus): ${c.pascal}Links => ({
${
  targets.length
    ? `  choices: {
${targets
  .map(
    (r) => `    ${relationName(r)}: async () =>
      (await bus().ask(${alias(c, r.module!, r.listQuery)}, {})).map((d) => ({ value: d.id, label: ${labelOf(r.labels)} || d.id })),`
  )
  .join('\n')}
  },
`
    : ''
}${
    lookups.length
      ? `  async linked(row) {
    const out: Array<{ label: string; value: string }> = []
${byField
  .map((list) => {
    const { field, relation: r } = list[0]!
    return `    const ${field.name} = row.${field.column}
    if (${field.name}) {
      const d = await optional(() => bus().ask(${alias(c, r.module ?? c.module.id, r.getQuery!)}, { ${r.getKey ?? 'id'}: ${field.name} }))
      if (d) out.push(${list.map((l) => `{ label: ${q(l.label)}, value: text(d.${l.source.path.split('.').join('?.')}) }`).join(', ')})
    }`
  })
  .join('\n')}
    return out
  },
`
      : ''
  }})
`
}

// --- Düğmenin başka modüldeki işi (actions) -------------------------------------------------------

/** application/<kayıt>.ts: arayüz ve düğme ile olayın ortak adım işlevi. */
export function stepApplication(c: EntityContext): string {
  const { approvals, calls } = c.access
  const M = machineName(c)
  const T = transitionType(c)
  const actions = hasActions(c)
  const results = calls.filter((x) => x.result)
  const asks = hasAsks(c)
  const now = asks ? 'current' : 'before'
  const record = c.lines ? `await detail(s.lines, ${now})` : `to${c.pascal}(${now})`
  const deps = [
    `readonly table: ScopedTable<${c.pascal}Row>`,
    ...(c.lines ? [`readonly lines: ScopedTable<${lineRow(c)}>`] : []),
    ...(actions ? [`readonly actions: ${c.pascal}Actions`] : []),
  ]
  return `
export type ${T} = (typeof ${M}.transitions)[number]['id']
${
  approvals.length
    ? `
/** Onaya giden düğmeler ve onay kuralındaki belge türü (Sistem yönetimi › Onay kuralları). */
export const ${c.pascal}Approvals: Readonly<Partial<Record<${T}, string>>> = {
${approvals.map((a) => `  ${q(a.transition)}: ${q(a.documentType)},`).join('\n')}
}
`
    : ''
}${
    results.length
      ? `
/** Komutun oluşturduğu kaydın kimliği bu kolona yazılır. */
const RESULT_COLUMNS: Readonly<Partial<Record<${T}, keyof ${c.pascal}Row>>> = {
${results.map((x) => `  ${q(x.transition)}: ${q(x.result!.column)},`).join('\n')}
}
`
      : ''
  }${
    actions
      ? `
/** Düğmenin başka modüllerdeki işi; infrastructure/adapters/${c.name}-actions.ts bağlar, aynı transaction'da çalışır. */
export interface ${c.pascal}Actions {${
          approvals.length
            ? `
  /** Eşleşen onay kuralı varsa talebi açar ve kimliğini döner; yoksa undefined. */
  requestApproval(documentType: string, record: ${detailType(c)}): Promise<string | undefined>
  cancelApproval(requestId: string, record: ${detailType(c)}): Promise<void>`
            : ''
        }${
          calls.length
            ? `
  /** Düğmeye bağlı komutu çalıştırır; oluşan kaydın kimliğini döner. */
  run(id: ${T}, record: ${detailType(c)}): Promise<string | undefined>`
            : ''
        }
}
`
      : ''
  }
export interface ${c.pascal}StepDeps {
  ${deps.join('\n  ')}
}

/** Durum geçişinin kendisi: düğme ve olay tüketicisi aynı adımı çalıştırır. Kaynak durumu çağıran denetler. */
export async function apply${c.pascal}Step(
  s: ${c.pascal}StepDeps,
  ctx: HandlerContext,
  before: ${c.pascal}Row,
  id: ${T},
  options: { readonly version?: number${asks ? `; readonly values?: Partial<${c.pascal}Row>` : ''}${approvals.length ? '; readonly approved?: boolean' : ''} } = {}
): Promise<${c.pascal}Row> {
  const step = ${M}.transitions.find((t) => t.id === id)!${asks ? '\n  // Düğmenin sorduğu bilgiler geçişten önce yazılmış sayılır.\n  const current = { ...before, ...options.values }' : ''}${hasRequired(c) ? `\n  assertFilled(${now}, id)` : ''}${hasConditions(c) ? `\n  ${approvals.length ? 'if (!options.approved) ' : ''}assertReady(${now}, id, ctx)` : ''}${c.lines ? `\n  if (step.requireLines) assertComplete(await find${c.lines.entity.pluralPascal}(s.lines, before.id))` : ''}
  const save = async (values: Partial<${c.pascal}Row>): Promise<${c.pascal}Row> => {
    const patch = { ${asks ? '...options.values, ' : ''}...values, updated_at: ctx.now().toISOString() }${checksOnStep(c) ? '\n    assertChecks({ ...before, ...patch }, ctx)' : ''}
    const version = await s.table.updateVersioned({ id: before.id }, options.version ?? before.version, patch)
    return { ...before, ...patch, version }
  }${actions ? `\n  const record = ${record}` : ''}${
    approvals.length
      ? `
  const documentType = ${c.pascal}Approvals[id]
  if (!options.approved) {
    if (documentType) {
      const requestId = await s.actions.requestApproval(documentType, record)
      if (requestId) return save({ status: ${q(APPROVAL_PENDING)}, approval_request_id: requestId, approval_note: '' })
    } else if (before.approval_request_id) await s.actions.cancelApproval(before.approval_request_id, record)
  }`
      : ''
  }${
    calls.length
      ? results.length
        ? `
  const created = await s.actions.run(id, record)
  const target = RESULT_COLUMNS[id]`
        : `
  await s.actions.run(id, record)`
      : ''
  }
  ${hasSignals(c) ? 'const after = await' : 'return'} save({ ${setSpread(c, now)}status: step.to${approvals.length ? ", approval_request_id: null, approval_note: ''" : ''}${results.length ? ', ...(target && created ? { [target]: created } : {})' : ''} })${hasSignals(c) ? `
  await ${signalName(c)}(ctx, id, to${c.pascal}(after), to${c.pascal}(before))
  return after` : ''}
}
`
}

export function actionsAdapter(c: EntityContext): string {
  const { approvals, calls } = c.access
  const number = c.fields.find((f) => f.type === 'number') ?? c.fields.find((f) => f.type === 'code' && f.required)
  const texts = openFields(c.fields).filter((f) => f.type === 'text')
  const title = texts.find((f) => f.name === 'name') ?? texts[0]
  const amounts = approvals.filter((a) => a.amount)
  const today = calls.some((x) => x.usesToday)
  const imports = contractImports(c, [
    ...(approvals.length ? ['CancelApproval', 'RequestApproval'].map((name) => ({ module: 'base', name })) : []),
    ...calls.map((x) => ({ module: x.module, name: x.const })),
  ])
  const [request, cancel] = [alias(c, 'base', 'RequestApproval'), alias(c, 'base', 'CancelApproval')]
  const denied = (what: string) => `Bu işlem için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı; ${what}.`
  return `/**
 * ${c.pluralLabel}: düğmelerin başka modüllerdeki işi (üreten: atlas make:entity). Komutlar çağıranın
 * transaction'ına katılır: biri hata verirse durum da değişmez.
 */
${approvals.length ? "import { AuthorizationError } from '@atlas/kernel'\n" : ''}import { ${today ? 'localDate, ' : ''}${calls.length ? 'withInputLabels, ' : ''}type CommandBus } from '@atlas/sdk'
${imports.join('\n')}
import type { ${c.pascal}Actions } from '../../application/${c.name}.ts'
${
  approvals.length
    ? `
/** base onay motoru kendi iznini ister; kullanıcıya neyin eksik olduğu söylenir. */
async function explain<T>(message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthorizationError) throw new AuthorizationError(message, { cause: error })
    throw error
  }
}
`
    : ''
}
export const ${c.camel}Actions = (commands: () => CommandBus): ${c.pascal}Actions => ({
${
  approvals.length
    ? `  async requestApproval(documentType, record) {
${
  amounts.length
    ? `    const amounts: Readonly<Record<string, readonly [string | null, string]>> = {
${amounts.map((a) => `      ${q(a.documentType)}: [record.${a.amount}, ${q(a.currency)}],`).join('\n')}
    }
    const [amount, currency] = amounts[documentType] ?? [null, '']
`
    : ''
}    const result = await explain(
      ${q(denied('onay kuralları bu izinle denetlenir'))},
      () =>
        commands().dispatch(${request}, {
          documentType,
          documentId: record.id,
          documentNo: ${number ? `record.${number.name}` : 'record.id'},
          title: ${title ? `\`${c.label.replace(/[\\`$]/g, '\\$&')}: \${record.${title.name}}\`.slice(0, 200)` : q(c.label)},
          link: \`/${c.module.id}/${c.plural}/\${record.id}\`,${amounts.length ? '\n          ...(amount ? { amount, currency } : {}),' : ''}
        })
    )
    return result.required ? result.requestId : undefined
  },
  async cancelApproval(requestId, record) {
    await explain(
      ${q(denied('açık onay talebi kayıtla birlikte kapanır'))},
      () => commands().dispatch(${cancel}, { requestId, documentId: record.id })
    )
  },
`
    : ''
}${
    calls.length
      ? `  async run(id, record) {${today ? '\n    const today = localDate(new Date())' : ''}
    switch (id) {
${calls
  .map((x) => {
    const labels = `{ ${x.labels.map(([path, label]) => `${q(path)}: ${q(label)}`).join(', ')} }`
    const dispatch = `await withInputLabels(${labels}, () => commands().dispatch(${alias(c, x.module, x.const)}, ${x.expression}))`
    return `      case ${q(x.transition)}:${x.once ? `\n        // Alan doluysa var olan kayıt kullanılır.\n        if (record.${x.result!.name}) return undefined` : ''}${x.result ? `\n        return (${dispatch}).id` : `\n        ${dispatch}\n        return undefined`}`
  })
  .join('\n')}
      default:
        return undefined
    }
  },
`
      : ''
  }})
`
}

// --- Olaylar (events) ----------------------------------------------------------------------------

export function eventsApplication(c: EntityContext): string {
  const M = machineName(c)
  const approval = hasApproval(c)
  const updates = eventUpdates(c)
  const steps = eventSteps(c)
  const stepped = hasSteppedEvents(c)
  const diffed = hasAfter(c) && updates
  const T = transitionType(c)
  const params = `table: ScopedTable<${c.pascal}Row>${stepped && c.lines ? `, lines: ScopedTable<${lineRow(c)}>` : ''}${stepped && hasActions(c) ? `, actions: ${c.pascal}Actions` : ''}`
  // Zorunlu alanı boş kayıtta olay yeniden denenmez; kullanıcı görsün diye etkinliğe yazılır.
  const checked = stepped && hasRequired(c)
  const blocked = checked ? "${missing.length ? `yapılamadı; boş alanlar: ${missing.join(', ')}` : 'bu durumda yapılamadı'}." : 'bu durumda yapılamadı.'
  const applied = [...(diffed && c.features.timeline ? [changesName(c)] : []), ...(diffed && hasSignals(c) ? [`to${c.pascal}`] : []), ...(stepped ? [`apply${c.pascal}Step`] : []), ...(checked ? [missingName(c)] : []), ...(approval ? [`${c.pascal}Approvals`] : []), ...(stepped && hasActions(c) ? [`type ${c.pascal}Actions`] : []), `type ${c.pascal}Row`, ...(steps ? [`type ${T}`] : [])]
  const deps = `{ table${stepped && c.lines ? ', lines' : ''}${stepped && hasActions(c) ? ', actions' : ''} }`
  return `/**
 * ${c.pluralLabel}: olay tüketicilerinin iç komutları (üreten: atlas make:entity). Yalnızca sistem kimliği
 * çalıştırır; tüketiciler infrastructure/adapters/${c.name}-events.ts içindedir. Hata olayı geri alır ve
 * yeniden denetir; tükenen olay outbox:dead-letter listesine düşer.
 */
import { AuthorizationError } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext, type ScopedTable } from '@atlas/sdk'
${stepped ? `import { ${M} } from '../contracts/index.ts'\n` : ''}import { ${applied.join(', ')} } from './${c.name}.ts'
${diffed && hasSignals(c) ? `import { ${signalName(c)} } from './${c.name}-signals.ts'\n` : ''}${stepped && c.lines ? `import type { ${lineRow(c)} } from './${c.lines.entity.name}.ts'\n` : ''}
const UPDATE = { permission: ${q(`${c.module.id}.${c.name}.update`)} } as const
const RESOURCE = ${q(`${c.module.id}.${c.name}`)}

function assertSystem(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError('Bu işlem yalnızca olay tüketicilerine açıktır.')
}
${
  updates
    ? `
export interface ${c.pascal}EventInput {
  /** Olayın adı; etkinlik notunda görünür */
  readonly event: string
  readonly where: Partial<${c.pascal}Row>
  readonly set: Partial<${c.pascal}Row>${steps ? `\n  readonly transition?: ${T}` : ''}
}
export const Apply${c.pascal}Event = defineCommand<${c.pascal}EventInput, void>(${q(`${c.module.id}.apply-${c.name}-event.v1`)})
`
    : ''
}${
    approval
      ? `
export interface ${c.pascal}ApprovalInput {
  readonly requestId: string
  readonly documentType: string
  readonly documentId: string
  readonly decision: 'granted' | 'rejected' | 'withdrawn'
  readonly reason?: string
}
export const Apply${c.pascal}Approval = defineCommand<${c.pascal}ApprovalInput, void>(${q(`${c.module.id}.apply-${c.name}-approval.v1`)})
`
      : ''
  }
export function ${c.camel}EventCommandHandlers(${params}) {
${
  updates
    ? `  const event: CommandHandlerRegistration<${c.pascal}EventInput, void> = {
    command: Apply${c.pascal}Event,
    access: UPDATE,
    async handle(input, ctx) {
      assertSystem(ctx)
      for (const { id } of await table.find(input.where)) {
        const row = await table.lockForUpdate({ id })
        if (!row) continue
        ${steps || diffed ? 'let current = row\n        ' : ''}if (Object.keys(input.set).length) {
          const patch = { ...input.set, updated_at: ctx.now().toISOString() }
          ${steps || diffed ? 'const version = ' : ''}await table.updateVersioned({ id }, row.version, patch)${steps || diffed ? '\n          current = { ...row, ...patch, version }' : ''}${hasSignals(c) ? `\n          await ${signalName(c)}(ctx, 'update', to${c.pascal}(current), to${c.pascal}(row))` : ''}
        }${
          steps
            ? `
        if (input.transition) {
          const step = ${M}.transitions.find((t) => t.id === input.transition)!
          // Geç ya da ikinci kez gelen olay: kayıt geçişin kaynağında değilse durum değişmez.
          ${checked ? `const missing = (step.from as readonly string[]).includes(current.status) ? ${missingName(c)}(current, step.id) : []
          ` : ''}if (${approval ? `current.status !== ${q(APPROVAL_PENDING)} && ` : ''}(step.from as readonly string[]).includes(current.status)${checked ? ' && !missing.length' : ''})
            ${diffed ? 'current = ' : ''}await apply${c.pascal}Step(${deps}, ctx, current, step.id)
          else if (current.status !== step.to)
            await ctx.activity.note(RESOURCE, id, \`\${input.event} geldi; "\${step.label}" ${blocked}\`)
        }`
            : ''
        }
        ctx.audit.resource(RESOURCE, id${diffed ? `, ${changesName(c)}(row, current)` : ''})
      }
    },
  }
`
    : ''
}${
    approval
      ? `  const approval: CommandHandlerRegistration<${c.pascal}ApprovalInput, void> = {
    command: Apply${c.pascal}Approval,
    access: UPDATE,
    async handle(input, ctx) {
      assertSystem(ctx)
      const row = await table.lockForUpdate({ id: input.documentId })
      const step = ${M}.transitions.find((t) => ${c.pascal}Approvals[t.id] === input.documentType)
      // Başka belgenin ya da eski bir talebin sonucu: yok sayılır.
      if (!row || !step || row.status !== ${q(APPROVAL_PENDING)} || row.approval_request_id !== input.requestId) return
      if (input.decision === 'granted') await apply${c.pascal}Step(${deps}, ctx, row, step.id, { approved: true })
      else {
        const text = input.decision === 'rejected' ? 'Onay reddedildi' : 'Onay talebi geri çekildi'
        const note = input.reason ? \`\${text}: \${input.reason}\` : \`\${text}.\`
        await table.updateVersioned({ id: row.id }, row.version, {
          status: step.from[0],
          approval_request_id: null,
          approval_note: note,
          updated_at: ctx.now().toISOString(),
        })
        await ctx.activity.note(RESOURCE, row.id, note)
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }
`
      : ''
  }  return [${[...(updates ? ['event'] : []), ...(approval ? ['approval'] : [])].join(', ')}]
}
`
}

const APPROVAL_EVENTS = [
  { decision: 'granted', event: 'ApprovalGrantedV1', reason: undefined },
  { decision: 'rejected', event: 'ApprovalRejectedV1', reason: 'reason' },
  { decision: 'withdrawn', event: 'ApprovalWithdrawnV1', reason: 'comment' },
] as const
export const APPROVAL_EVENT_NAMES = ['base.approval-granted.v1', 'base.approval-rejected.v1', 'base.approval-withdrawn.v1']

const consumerName = (c: EntityContext, id: string) => `${c.module.id}.${c.name}-${id}`

export function eventsAdapter(c: EntityContext): string {
  const { listeners } = c.access
  const approval = hasApproval(c)
  const updates = eventUpdates(c)
  const creates = listeners.some((l) => l.action === 'create')
  const imports = contractImports(c, [
    ...(approval ? APPROVAL_EVENTS.flatMap((e) => [e.event, `parse${e.event}`].map((name) => ({ module: 'base', name }))) : []),
    ...listeners.flatMap((l) => [l.const, ...(l.parser ? [l.parser] : [])].map((name) => ({ module: l.module, name }))),
    ...(creates ? [{ module: c.module.id, name: `Create${c.pascal}` }] : []),
  ])
  const commands = [...(updates ? [`Apply${c.pascal}Event`] : []), ...(approval ? [`Apply${c.pascal}Approval`] : [])]
  const consumer = (l: Listener) => {
    const optional = l.set.filter((x) => x.conditional)
    const body = [
      `const e = ${l.parser ? `${alias(c, l.module, l.parser)}(payload)` : 'payload'}`,
      ...l.when.map((w) => `if (!(${w})) return`),
    ]
    if (l.action === 'create')
      body.push(
        ...optional.map((x) => `const ${x.key} = ${x.expression}`),
        `await ctx.commands.dispatch(Create${c.pascal}, {`,
        ...l.set.map((x) => {
          if (!x.conditional) return `  ${x.key}: ${x.expression},`
          const f = c.fields.find((y) => y.name === x.key)!
          return `  ...(${f.type === 'bool' || f.type === 'int' ? `${x.key} !== undefined && ${x.key} !== null` : x.key} ? { ${x.key} } : {}),`
        }),
        ...c.fields.filter((f) => f.required && f.type === 'bool' && !l.set.some((x) => x.key === f.name)).map((f) => `  ${f.name}: ${f.default === 'true'},`),
        ...(c.lines ? ['  lines: [],'] : []),
        '})'
      )
    else {
      const m = l.match!
      if (m.optional) body.push(`const key = ${m.expression}`, 'if (!key) return')
      body.push(
        `await ctx.commands.dispatch(Apply${c.pascal}Event, {`,
        `  event: ${q(l.event)},`,
        `  where: { ${m.column}: ${m.optional ? 'key' : m.expression} },`,
        `  set: {${l.set.length ? ` ${l.set.map((x) => `${x.key}: ${x.expression}`).join(', ')} ` : ''}},`,
        ...(l.transition ? [`  transition: ${q(l.transition)},`] : []),
        '})'
      )
    }
    const usesPayload = body.slice(1).some((line) => /\be[.?]/.test(line))
    return `  subscribe.register({
    name: ${q(consumerName(c, l.id))},
    event: ${alias(c, l.module, l.const)},
    async handle(${usesPayload ? '{ payload }' : '_envelope'}, ctx) {
${(usesPayload ? body : body.slice(1)).map((line) => `      ${line}`).join('\n')}
    },
  })`
  }
  const decision = (e: (typeof APPROVAL_EVENTS)[number]) => `  subscribe.register({
    name: ${q(consumerName(c, `approval-${e.decision}`))},
    event: ${alias(c, 'base', e.event)},
    async handle({ payload }, ctx) {
      const e = ${alias(c, 'base', `parse${e.event}`)}(payload)
      if (!APPROVAL_TYPES.has(e.documentType)) return
      await ctx.commands.dispatch(Apply${c.pascal}Approval, {
        requestId: e.requestId,
        documentType: e.documentType,
        documentId: e.documentId,
        decision: ${q(e.decision)},${e.reason ? `\n        reason: e.${e.reason},` : ''}
      })
    },
  })`
  return `/**
 * ${c.pluralLabel}: olay tüketicileri (üreten: atlas make:entity). Olay bir komuta çevrilir ve tüketicinin
 * transaction'ında çalışır; inbox aynı olayı ikinci kez işletmez.
 */
import type { SubscriberRegistry } from '@atlas/sdk'
${imports.join('\n')}
${commands.length ? `import { ${commands.join(', ')} } from '../../application/${c.name}-events.ts'\n` : ''}${
    approval
      ? `import { ${c.pascal}Approvals } from '../../application/${c.name}.ts'

const APPROVAL_TYPES = new Set(Object.values(${c.pascal}Approvals))
`
      : ''
  }
export function register${c.pascal}Events(subscribe: SubscriberRegistry): void {
${[...listeners.map(consumer), ...(approval ? APPROVAL_EVENTS.map(decision) : [])].join('\n')}
}
`
}

export function eventsTest(c: EntityContext): string {
  const expected = [
    ...c.access.listeners.map((l) => [consumerName(c, l.id), l.event]),
    ...(hasApproval(c) ? APPROVAL_EVENTS.map((e, i) => [consumerName(c, `approval-${e.decision}`), APPROVAL_EVENT_NAMES[i]!]) : []),
  ]
  return `/** ${c.pluralLabel}: dinlenen olaylar (üreten: atlas make:entity). */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { register${c.pascal}Events } from '../../infrastructure/adapters/${c.name}-events.ts'

it('tüketici adları sabittir; dinlenen her olay manifestte bildirilir', () => {
  const found: string[][] = []
  register${c.pascal}Events({ register: (r) => void found.push([r.name, r.event.name]) })
  // Ad, tekrar korumasının anahtarıdır: değişirse eski olaylar yeniden işlenir.
  expect(found).toEqual([
${expected.map((x) => `    [${x.map((v) => q(v!)).join(', ')}],`).join('\n')}
  ])
  const manifest = JSON.parse(readFileSync(new URL('../../module.json', import.meta.url), 'utf8')) as {
    events: { subscribes: string[] }
  }
  expect(manifest.events.subscribes).toEqual(expect.arrayContaining(found.map(([, event]) => event)))
})
`
}

// --- Başka modülün ekranındaki panel (panels) -------------------------------------------------------

const panelFields = (c: EntityContext): Field[] => {
  const key = c.fields.find((f) => f.type === 'number') ?? c.fields.find((f) => f.type === 'code')
  const rest = openFields(c.fields).filter((f) => f !== key && !['textarea', 'relation', 'secret'].includes(f.type))
  return [...(key ? [key] : []), ...rest].slice(0, 4)
}
const panelQuery = (c: EntityContext) => `Find${c.pluralPascal}ForPanel`

export function panelsApplication(c: EntityContext): string {
  const fields = panelFields(c)
  const totals = c.lines?.totals ?? []
  const has = (...types: string[]) => [...fields, ...totals].some((f) => types.includes(f.type))
  const cell = (f: { readonly type: string }, v: string, options?: string) => {
    if (options) return `${options}.find((o) => o.value === ${v})?.label ?? ''`
    if (f.type === 'bool') return `${v} ? 'Evet' : 'Hayır'`
    if (f.type === 'date') return `dmy(${v})`
    if (f.type === 'money') return `num(${v}, 2)`
    if (f.type === 'decimal') return `num(${v}, 0)`
    if (f.type === 'int') return `String(${v} ?? '')`
    return v
  }
  const names = [...new Set(c.access.panels.map((p) => p.field.name))]
  const contracts = [...(c.machine ? [machineName(c)] : []), ...fields.filter((f) => f.type === 'select').map((f) => selectOptions(c, f))]
  const cells = [
    ...fields.map((f) => cell(f, `d.${f.name}`, f.type === 'select' ? selectOptions(c, f) : undefined)),
    ...totals.map((t) => cell(t, `d.${t.name}`)),
    ...(c.machine ? [`${machineName(c)}.states.find((s) => s.id === d.status)?.label ?? d.status`] : []),
  ]
  const lines = totals.length > 0
  return `/**
 * ${c.pluralLabel}: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/${c.name}-panels.ts, görünüm resources/views/${c.plural}/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
${contracts.length ? `import { ${contracts.join(', ')} } from '../contracts/index.ts'\n` : ''}import { to${c.pascal}, ${c.features.owner ? `${visibleName(c)}, ` : ''}${teamsImport(c)}type ${c.pascal}Row } from './${c.name}.ts'
${lines ? `import { with${c.pascal}Totals, type ${lineRow(c)} } from './${c.lines!.entity.name}.ts'\n` : ''}
/** Panelin eşleştiği alanlar */
const COLUMNS = { ${names.map((n) => `${n}: ${q(c.fields.find((f) => f.name === n)!.column)}`).join(', ')} } as const
type PanelField = keyof typeof COLUMNS
export interface ${c.pascal}PanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: ${c.module.id}.${c.name}.read */
export const ${panelQuery(c)} = defineQuery<{ readonly field: PanelField; readonly value: string }, ${c.pascal}PanelRow[]>(
  ${q(`${c.module.id}.find-${c.plural}-for-panel.v1`)}
)
${has('date') ? "\nconst dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')" : ''}${
    has('money', 'decimal')
      ? "\nconst num = (v: string | null, digits: number) =>\n  v === null ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: 4 })"
      : ''
  }
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function ${c.camel}PanelQueryHandlers(table: ScopedTable<${c.pascal}Row>${lines ? `, lines: ScopedTable<${lineRow(c)}>` : ''}${teamsParam(c)}) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ${c.pascal}PanelRow[]> = {
    query: ${panelQuery(c)},
    access: { permission: ${q(`${c.module.id}.${c.name}.read`)} },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(${names.join('|')})$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input${c.features.owner ? ', ctx' : ''}) {
      const found = ${
        c.features.owner
          ? `(${visibleRows(c, "await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })")}).slice(0, LIMIT)`
          : "await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })"
      }
      return (${lines ? `await with${c.pascal}Totals(lines, found)` : 'found'}).map(to${c.pascal}).map((d) => ({
        id: d.id,
        cells: [${cells.join(', ')}],
      }))
    },
  }
  return [rows]
}
`
}

export function panelsAdapter(c: EntityContext): string {
  const { panels } = c.access
  return `/** ${c.pluralLabel}: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
${contractImports(c, panels.map((p) => ({ module: p.module, name: p.const }))).join('\n')}
import { ${panelQuery(c)} } from '../../application/${c.name}-panels.ts'

export function register${c.pascal}Panels(extensions: ExtensionRegistry): void {
${panels
  .map(
    (p) => `  extensions.panel(${alias(c, p.module, p.const)}, {
    id: ${q(p.id)},
    title: ${q(p.title)},
    template: ${q(`${c.module.id}::${c.plural}/_panel`)},
    permission: ${q(`${c.module.id}.${c.name}.read`)},
    async load(input, ctx) {
      const value = input.${p.input.split('.').join('?.')}
      if (!value) return undefined
      const rows = await ctx.queries.ask(${panelQuery(c)}, { field: ${q(p.field.name)}, value })
      return rows.length ? { rows } : undefined
    },
  })`
  )
  .join('\n')}
}
`
}

export function panelView(c: EntityContext): string {
  const heads = [
    ...panelFields(c).map((f) => ({ label: f.label, num: ['int', 'decimal', 'money'].includes(f.type) })),
    ...(c.lines?.totals ?? []).map((t) => ({ label: t.label, num: true })),
    ...(c.machine ? [{ label: 'Durum', num: false }] : []),
  ]
  const cls = (num: boolean) => (num ? ' class="ax-num"' : '')
  return `{{-- ${c.module.name} · ${c.pluralLabel}: başka modülün ekranındaki panel (üreten: atlas make:entity) --}}
@component('ui::components/data_table', { columnFilters: false })
  @slot('header')
${heads.map((h) => `    <th scope="col"${cls(h.num)}>${h.label}</th>`).join('\n')}
  @end
  @each(r in rows)
    <tr>
${heads.map((h, i) => `      <td${cls(h.num)}>${i === 0 ? `<a href="/${c.module.id}/${c.plural}/{{ r.id }}">{{ r.cells[0] || 'Aç' }}</a>` : `{{ r.cells[${i}] }}`}</td>`).join('\n')}
    </tr>
  @end
@end
`
}

// --- Kayıt ekranı ------------------------------------------------------------------------------------

/** Onay sonucu, bağlı bilgiler ve başka modüllerin panelleri (form.edge). */
export const approvalBanner = (c: EntityContext): string =>
  hasApproval(c)
    ? `
  @if(approval)
    @component('ui::components/alert', { variant: approval.variant, layout: 'singleline' })
      {{ approval.text }}
      @slot('actions')
        @if(approval.href)
          @!component('ui::components/button', { text: 'Onay talebini aç', icon: 'ti ti-arrow-right', variant: 'subtle', size: 'sm', href: approval.href })
        @end
      @end
    @end
    <div style="height: 12px"></div>
  @end`
    : ''
export const linkedView = (c: EntityContext): string =>
  hasLookups(c)
    ? `
    @if(linked.length)
      @component('ui::components/accordion', { title: 'Bağlı kayıt bilgileri', open: true })
        @!component('ui::components/kv_list', { items: linked.map((l) => ({ label: l.label, value: l.value || '–' })) })
      @end
    @end`
    : ''
export const panelsView = (c: EntityContext): string =>
  c.access.panelSlot
    ? `
  @each(p in panels)
    @component('ui::components/accordion', { title: p.title, open: true })
      <div data-panel="{{ p.id }}">{{{ p.html }}}</div>
    @end
  @end`
    : ''

