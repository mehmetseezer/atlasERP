/**
 * Dışa aktarma ve rapor şablonları: sözleşme, sorgular, ekran ve CSV. Gruplama ve toplam hesabı @atlas/sdk
 * `summarize` işlevindedir; üretilen kod yalnızca alanların nereden okunacağını söyler.
 */
import { listedFields } from '../../src/design.ts'
import { q } from '../../src/naming.ts'
import { CREATED, type Dimension, type Report } from '../../src/reports.ts'
import {
  hasGuarded,
  machineName,
  mapShown,
  relationName,
  selectOptions,
  shownName,
  totalsOf,
  teamsImport,
  teamsParam,
  visibleName,
  visibleRows,
  withheldName,
  type EntityContext,
} from './context.ts'
import { choicesQuery } from './access.ts'

export const hasReports = (c: EntityContext) => c.output.reports.length > 0
export const reportRoute = (r: Pick<Report, 'id'>) => `report-${r.id}`
export const exportQuery = (c: EntityContext) => `Export${c.pluralPascal}`
const reportQuery = (c: EntityContext) => `Run${c.pascal}Report`
const reportExportQuery = (c: EntityContext) => `Export${c.pascal}Report`
const reportsName = (c: EntityContext) => `${c.pascal}Reports`
const perm = (c: EntityContext, action: string) => `${c.module.id}.${c.name}.${action}`
const lineRow = (c: EntityContext) => `${c.lines!.entity.pascal}Row`

// --- Sözleşme ---------------------------------------------------------------------------------

export function reportContracts(c: EntityContext): string {
  const named = (list: ReadonlyArray<{ readonly name: string; readonly label: string }>) =>
    `[${list.map((x) => `{ name: ${q(x.name)}, label: ${q(x.label)} }`).join(', ')}]`
  return `/** ${c.pluralLabel}: dışa aktarma${hasReports(c) ? ' ve raporlar' : ''} (üreten: atlas make:entity). */
import { defineQuery${hasReports(c) ? ', type ReportCuts, type ReportGroup, type ReportTotals' : ''} } from '@atlas/sdk'
import type { ${c.pascal}Dto } from './${c.name}.ts'

/** İzin: ${perm(c, 'export')}. Bütün kayıtlar. */
export const ${exportQuery(c)} = defineQuery<Record<string, never>, ${c.pascal}Dto[]>(${q(`${c.module.id}.export-${c.plural}.v1`)})
${
  hasReports(c)
    ? `
export type ${c.pascal}ReportId = ${c.output.reports.map((r) => q(r.id)).join(' | ')}
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const ${reportsName(c)}: ReadonlyArray<{
  readonly id: ${c.pascal}ReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = [
${c.output.reports
  .map(
    (r) => `  {
    id: ${q(r.id)},
    label: ${q(r.label)},
    date: ${q(r.date.label)},
    filters: ${named(r.filters)},
    groups: ${named(r.groups)},
    totals: ${named(r.totals)},
  },`
  )
  .join('\n')}
]

export interface ${c.pascal}ReportInput {
  readonly report: ${c.pascal}ReportId
  /** YYYY-AA-GG; verilirse tarihi boş kayıtlar sayılmaz */
  readonly from?: string
  readonly to?: string
  /** Verilmezse kayıtlar tek tek listelenir */
  readonly group?: string
  /** Grafikte seriler; gruplamayla birlikte verilir */
  readonly split?: string
  /** Ölçüt adı → değer */
  readonly filters?: Readonly<Record<string, string>>
}
/** \`cells\` ve \`panels\` grafikler içindir. */
export interface ${c.pascal}ReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly ${c.pascal}Dto[]
  readonly total: ReportTotals
}
/** İzin: ${perm(c, 'report')} */
export const ${reportQuery(c)} = defineQuery<${c.pascal}ReportInput, ${c.pascal}ReportDto>(${q(`${c.module.id}.run-${c.name}-report.v1`)})
/** İzin: ${perm(c, 'export')}. Aynı rapor, CSV için. */
export const ${reportExportQuery(c)} = defineQuery<${c.pascal}ReportInput, ${c.pascal}ReportDto>(${q(`${c.module.id}.export-${c.name}-report.v1`)})
`
    : ''
}`
}

// --- Sorgular ---------------------------------------------------------------------------------

const dateValue = (r: Report) => (r.date.name === CREATED ? 'localDate(new Date(d.createdAt))' : `d.${r.date.name} ?? ''`)

function groupValue(r: Report, g: Dimension): string {
  if (g.kind === 'month') return r.date.name === CREATED ? `${dateValue(r)}.slice(0, 7)` : `(${dateValue(r)}).slice(0, 7)`
  if (g.kind === 'bool') return `String(d.${g.name})`
  return g.kind === 'status' || g.kind === 'text' || g.field?.required ? `d.${g.name}` : `d.${g.name} ?? ''`
}

export function reportApplication(c: EntityContext): string {
  const reports = c.output.reports
  const totals = totalsOf(c).length > 0
  const created = reports.some((r) => r.date.name === CREATED)
  const rows = (where: string) => (totals ? `await with${c.pascal}Totals(lines, ${visibleRows(c, `await table.find(${where})`)})` : visibleRows(c, `await table.find(${where})`))
  const owner = !!c.features.owner
  const viewer = owner || hasGuarded(c)
  const scoped = reports.some((r) => r.states)
  const column = (d: Dimension) => d.field?.column ?? d.name
  const where = (d: Dimension) =>
    d.kind === 'bool' ? `(v) => ({ ${column(d)}: v === 'true' ? 1 : 0 })` : `(v) => ({ ${column(d)}: v })`
  const entries = (list: readonly string[]) => (list.length ? `{\n${list.map((x) => `      ${x},`).join('\n')}\n    }` : '{}')
  return `/**
 * ${c.pluralLabel}: dışa aktarma${reports.length ? ' ve raporlar' : ''} (üreten: atlas make:entity).${reports.length ? '\n * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.' : ''}
 */
import { ${[...(reports.length ? ['InputReader'] : []), ...(created ? ['localDate'] : []), ...(reports.length ? ['reportCuts', 'summarize'] : []), 'type QueryHandlerRegistration', ...(reports.length ? ['type ReportValue'] : []), 'type ScopedTable', ...(reports.length ? ['type TableWhere'] : [])].join(', ')} } from '@atlas/sdk'
import {
  ${[
    exportQuery(c),
    ...(reports.length ? [reportExportQuery(c), reportQuery(c)] : []),
    `type ${c.pascal}Dto`,
    ...(reports.length ? [`type ${c.pascal}ReportDto`, `type ${c.pascal}ReportId`, `type ${c.pascal}ReportInput`] : []),
  ].join(',\n  ')},
} from '../contracts/index.ts'
import { ${hasGuarded(c) ? `${shownName(c)}, ` : ''}to${c.pascal}, ${owner ? `${visibleName(c)}, ` : ''}${teamsImport(c)}type ${c.pascal}Row } from './${c.name}.ts'
${totals ? `import { with${c.pascal}Totals, type ${lineRow(c)} } from './${c.lines!.entity.name}.ts'\n` : ''}
const EXPORT = { permission: ${q(perm(c, 'export'))} } as const
${
  reports.length
    ? `const REPORT = { permission: ${q(perm(c, 'report'))} } as const
const DATE = /^\\d{4}-\\d{2}-\\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: ${c.pascal}Dto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<${c.pascal}Row>>>
  readonly groups: Readonly<Record<string, (d: ${c.pascal}Dto) => string>>
  readonly totals: Readonly<Record<string, (d: ${c.pascal}Dto) => ReportValue>>${scoped ? '\n  /** Rapora giren durumlar; verilmezse hepsi */\n  readonly states?: readonly string[]' : ''}
}
const RULES: Readonly<Record<${c.pascal}ReportId, Rule>> = {
${reports
  .map(
    (r) => `  ${q(r.id)}: {
    date: (d) => ${dateValue(r)},
    filters: ${entries(r.filters.map((f) => `${f.name}: ${where(f)}`))},
    groups: ${entries(r.groups.map((g) => `${g.name}: (d) => ${groupValue(r, g)}`))},
    totals: ${entries(r.totals.map((t) => `${t.name}: (d) => d.${t.name}`))},${r.states ? `\n    states: [${r.states.map(q).join(', ')}],` : ''}
  },`
  )
  .join('\n')}
}

function readInput(input: unknown): ${c.pascal}ReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(${reports.map((x) => x.id).join('|')})$/ }) ?? '') as ${c.pascal}ReportId
  const from = r.text('from', { max: 10, pattern: DATE })
  const to = r.text('to', { max: 10, pattern: DATE })
  const group = r.text('group', { max: 60 })
  const split = r.text('split', { max: 60 })
  // Rapor geçersizse öbür girdiler onun kurallarıyla denetlenemez.
  r.done()
  const rule = RULES[report]
  if (group && !Object.hasOwn(rule.groups, group)) r.issues.push({ path: 'group', message: 'bu raporda böyle bir gruplama yok' })
  if (split && (!group || split === group || !Object.hasOwn(rule.groups, split))) r.issues.push({ path: 'split', message: 'bu gruplamayla kullanılamaz' })
  const nested = r.nested('filters')
  const filters: Record<string, string> = {}
  for (const name of Object.keys(rule.filters)) {
    const value = nested.text(name)
    if (value) filters[name] = value
  }
  r.absorb('filters', nested)
  r.done()
  return { report, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(group ? { group } : {}), ...(split ? { split } : {}), filters }
}
`
    : ''
}
export function ${c.camel}ReportQueryHandlers(table: ScopedTable<${c.pascal}Row>${totals ? `, lines: ScopedTable<${lineRow(c)}>` : ''}${teamsParam(c)}) {
  const all: QueryHandlerRegistration<Record<string, never>, ${c.pascal}Dto[]> = {
    query: ${exportQuery(c)},
    access: EXPORT,
    async handle(${viewer ? '_input, ctx' : ''}) {
      return (${rows("{}, { orderBy: [['created_at', 'desc']] }")}).map(to${c.pascal})${mapShown(c)}
    },
  }
${
  reports.length
    ? `  async function run(input: ${c.pascal}ReportInput${viewer ? `, ctx: Parameters<typeof ${owner ? visibleName(c) : shownName(c)}>[0]` : ''}): Promise<${c.pascal}ReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<${c.pascal}Row> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (${rows("where, { orderBy: [['created_at', 'desc']] }")}).map(to${c.pascal})${mapShown(c)}${scoped ? '.filter((d) => !rule.states || rule.states.includes(d.status))' : ''}
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<${c.pascal}ReportInput, ${c.pascal}ReportDto> = {
    query: ${reportQuery(c)},
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<${c.pascal}ReportInput, ${c.pascal}ReportDto> = {
    query: ${reportExportQuery(c)},
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]`
    : '  return [all]'
}
}
`
}

// --- Ekran ve CSV -----------------------------------------------------------------------------

export function reportController(c: EntityContext): string {
  const reports = c.output.reports
  const M = machineName(c)
  const totals = totalsOf(c)
  const relations = [...new Map(c.fields.filter((f) => f.type === 'relation').map((f) => [c.relations[f.name]!.key, c.relations[f.name]!])).values()]
  const has = (...types: string[]) => [...c.fields, ...totals].some((f) => types.includes(f.type))
  const listed = new Set(listedFields(c).map((f) => f.name))
  const own = [...new Set(relations.filter((r) => !r.module).map((r) => r.listQuery))]
  const coded = c.fields.filter((f) => ['select', 'relation', 'bool'].includes(f.type))
  const choices = coded.length > 0 || !!c.machine
  const optionSource = (f: (typeof coded)[number]) =>
    f.type === 'bool' ? `${f.name}: YES_NO` : f.type === 'select' ? `${f.name}: ${selectOptions(c, f)}` : `${f.name}: ${relationName(c.relations[f.name]!)}`
  const value = (f: { readonly name: string; readonly type: string }) => {
    if (f.type === 'bool') return `labelOf(o.${f.name}, String(d.${f.name}))`
    if (['select', 'relation'].includes(f.type)) return `labelOf(o.${f.name}, d.${f.name})`
    if (f.type === 'date') return `dmy(d.${f.name})`
    return f.type === 'int' ? `String(d.${f.name} ?? '')` : `d.${f.name} ?? ''`
  }
  const columns = [
    ...c.fields.map((f) => ({ ...f, on: listed.has(f.name) })),
    ...totals.map((t) => ({ ...t, on: true })),
    ...c.features.measures.map((m) => ({ ...m, on: true })),
  ].map((f) => {
    const digits = f.type === 'money' ? ', digits: 2' : ['decimal', 'int'].includes(f.type) ? ', digits: 0' : ''
    const text = ['text', 'code', 'textarea', 'number', 'secret'].includes(f.type) || totals.some((t) => t.name === f.name) || ('required' in f && f.required && ['money', 'decimal'].includes(f.type)) ? (['int', 'bool', 'select', 'relation', 'date'].includes(f.type) ? value(f) : `d.${f.name}`) : value(f)
    return `  { ${'permission' in f && f.permission ? `field: ${q(f.name)}, ` : ''}label: ${q(f.label)}, listed: ${f.on}${digits}, text: (d) => ${text} },`
  })
  if (c.machine) columns.push(`  { label: 'Durum', listed: true, text: (d) => labelOf(o.status, d.status) },`)
  const usesOptions = coded.length > 0 || !!c.machine
  const digitsOf = [...new Map(reports.flatMap((r) => r.totals).map((t) => [t.name, t.type === 'money' ? 2 : 0])).entries()]
  const grouped = reports.some((r) => r.groups.length)
  const month = reports.some((r) => r.groups.some((g) => g.kind === 'month'))
  const file = `${c.plural}-`
  const columnsCall = hasGuarded(c) ? `await columnsOf(ctx${choices ? ', options' : ''})` : `columnsOf(${choices ? 'options' : ''})`
  return `/** ${c.module.name} · ${c.pluralLabel}: dışa aktarma${reports.length ? ' ve rapor ekranları' : ''} (üreten: atlas make:entity). */
${relations.length ? "import { AuthorizationError } from '@atlas/kernel'\n" : ''}import { localDate, ${grouped ? 'reportCharts, ' : ''}${reports.length ? 'respond, ' : ''}toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ${[
    exportQuery(c),
    ...(reports.length ? [reportExportQuery(c), reportsName(c), reportQuery(c)] : []),
    ...own,
    ...(relations.some((r) => r.module) ? [choicesQuery(c)] : []),
    ...(c.machine ? [M] : []),
    ...c.fields.filter((f) => f.type === 'select').map((f) => selectOptions(c, f)),
    `type ${c.pascal}Dto`,
    ...(reports.length ? [`type ${c.pascal}ReportDto`, `type ${c.pascal}ReportId`, `type ${c.pascal}ReportInput`] : []),
  ].join(',\n  ')},
} from '../../../contracts/index.ts'${hasGuarded(c) ? `\nimport { ${withheldName(c)} } from './${c.name}.controller.ts'` : ''}

const PREFIX = ${q(c.plural)}
${choices ? `interface Option {\n  readonly value: string\n  readonly label: string\n}\n` : ''}${has('date') ? "const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')\n" : ''}${
    usesOptions
      ? "const labelOf = (options: readonly Option[], value: string | null) =>\n  value ? (options.find((x) => x.value === value)?.label ?? 'Listede olmayan kayıt') : ''\n"
      : ''
  }${has('bool') ? "const YES_NO: readonly Option[] = [{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }]\n" : ''}${
    relations.length
      ? `
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
`
      : ''
  }${
    choices
      ? `
/** Seçenekli alanların etiketleri */
async function optionsOf(${relations.length ? 'ctx' : '_ctx'}: HttpRequestContext) {
${
  relations.length
    ? `  const [${relations.map(relationName).join(', ')}] = await Promise.all([
${relations
  .map((r) =>
    r.module
      ? `    readable(() => ctx.queries.ask(${choicesQuery(c)}, { source: ${q(relationName(r))} })),`
      : `    readable(async () =>
      (await ctx.queries.ask(${r.listQuery}, {})).map((d) => ({ value: d.id, label: ${r.labels.length > 1 ? `[${r.labels.map((l) => `d.${l}`).join(', ')}].filter(Boolean).join(' · ')` : `d.${r.labels[0]}`} || d.id }))
    ),`
  )
  .join('\n')}
  ])
`
    : ''
}  return {
${[...coded.map(optionSource), ...(c.machine ? [`status: ${M}.states.map((s): Option => ({ value: s.id, label: s.label }))`] : [])].map((x) => `    ${x},`).join('\n')}
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>
`
      : ''
  }
interface Column {
${hasGuarded(c) ? '  /** İzne bağlı alan: izni olmayana sütun yazılmaz */\n  readonly field?: string\n' : ''}  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ${c.pascal}Dto) => string
}
${hasGuarded(c) ? 'const allColumns' : 'const columnsOf'} = (${usesOptions ? 'o: Options' : ''}): Column[] => [
${columns.join('\n')}
]
${
  hasGuarded(c)
    ? `async function columnsOf(ctx: HttpRequestContext${usesOptions ? ', o: Options' : ''}): Promise<Column[]> {
  const withheld = await ${withheldName(c)}(ctx)
  return allColumns(${usesOptions ? 'o' : ''}).filter((x) => !x.field || !withheld.includes(x.field))
}
`
    : ''
}
const csvNumber = (v: string) => v.replace('.', ',')
function download(name: string, header: readonly string[], rows: ReadonlyArray<readonly string[]>): HttpResponse {
  return {
    kind: 'download',
    filename: \`\${name}-\${localDate(new Date())}.csv\`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(header, rows),
  }
}
const recordRows = (columns: readonly Column[], records: readonly ${c.pascal}Dto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const ${choices ? '[records, options]' : 'records'} = ${choices ? `await Promise.all([ctx.queries.ask(${exportQuery(c)}, {}), optionsOf(ctx)])` : `await ctx.queries.ask(${exportQuery(c)}, {})`}
  const columns = ${columnsCall}
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
${
  reports.length
    ? `
const num = (v: string, digits: number) =>
  v === '' ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: 4 })
const TOTAL_DIGITS: Readonly<Record<string, number>> = { ${digitsOf.map(([n, d]) => `${n}: ${d}`).join(', ')} }
const reportOf = (id: ${c.pascal}ReportId) => ${reportsName(c)}.find((r) => r.id === id)!

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır. */
function criteria(ctx: HttpRequestContext, id: ${c.pascal}ReportId): ${c.pascal}ReportInput {
  const text = (k: string) => (typeof ctx.query[k] === 'string' ? ctx.query[k].slice(0, 200) : '')
  const date = (k: string) => (/^\\d{4}-\\d{2}-\\d{2}$/.test(text(k)) ? text(k) : '')
  const report = reportOf(id)
  const group = report.groups.some((g) => g.name === text('group')) ? text('group') : ''
  const split = group && text('split') !== group && report.groups.some((g) => g.name === text('split')) ? text('split') : ''
  const filters = Object.fromEntries(report.filters.map((f): [string, string] => [f.name, text(\`f_\${f.name}\`)]).filter(([, v]) => v))
  return { report: id, ...(date('from') ? { from: date('from') } : {}), ...(date('to') ? { to: date('to') } : {}), ...(group ? { group } : {}), ...(split ? { split } : {}), filters }
}
${
  grouped
    ? `
/** Gruplanan değerin ekrandaki adı */
function groupLabel(${choices ? 'options: Options, ' : ''}group: string, key: string): string {
  if (!key) return 'Belirtilmemiş'
${month ? "  if (group === 'month') return key.split('-').reverse().join('.')\n" : ''}${choices ? '  const list = (options as Readonly<Record<string, readonly Option[]>>)[group]\n  return list ? labelOf(list, key) : key' : '  return key'}
}

/** Grupları etiketler ve sıralar: ay eskiden yeniye, öbürleri büyükten küçüğe. */
function groupsOf(input: ${c.pascal}ReportInput, data: ${c.pascal}ReportDto${choices ? ', options: Options' : ''}) {
  const first = reportOf(input.report).totals[0]?.name
  const size = (g: ${c.pascal}ReportDto['groups'][number]) => (first ? Number(g.totals[first]) : g.count)
  return data.groups
    .map((g) => ({ ...g, label: groupLabel(${choices ? 'options, ' : ''}input.group ?? '', g.key), size: size(g) }))
    .sort((a, b) => ${month ? "(input.group === 'month' ? a.key.localeCompare(b.key) : b.size - a.size || a.label.localeCompare(b.label, 'tr'))" : "b.size - a.size || a.label.localeCompare(b.label, 'tr')"})
}
`
    : ''
}
export const report = (id: ${c.pascal}ReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const meta = reportOf(id)
  const [data, ${choices ? 'options, ' : ''}canExport] = await Promise.all([ctx.queries.ask(${reportQuery(c)}, input), ${choices ? 'optionsOf(ctx), ' : ''}ctx.can(${q(perm(c, 'export'))})])
  const totalText = (name: string, v: string) => num(v, TOTAL_DIGITS[name] ?? 0)
  const columns = ${hasGuarded(c) ? `(${columnsCall})` : columnsCall}.filter((x) => x.listed)
${grouped ? `  const groups = groupsOf(input, data${choices ? ', options' : ''})\n  const groupName = meta.groups.find((g) => g.name === input.group)?.label ?? ''\n` : ''}${choices ? '  const lists: Readonly<Record<string, readonly Option[]>> = options\n' : ''}  const query = new URLSearchParams(Object.entries(ctx.query).filter((x): x is [string, string] => typeof x[1] === 'string' && x[1] !== ''))
  const href = (name: string) => (query.size ? \`\${ctx.url(name)}?\${query}\` : ctx.url(name))
  return respond.view(${q(`${c.module.id}::${c.plural}/report`)}, {
    title: meta.label,
    tabs: [
      { label: ${q(c.pluralLabel)}, href: ctx.url(\`\${PREFIX}.index\`) },
      ...${reportsName(c)}.map((r) => ({ label: r.label, href: ctx.url(\`\${PREFIX}.report-\${r.id}\`), active: r.id === id })),
    ],
    count: data.total.count,
    dateLabel: meta.date,
    values: { from: input.from ?? '', to: input.to ?? '', group: input.group ?? '', split: input.split ?? '' },
    filters: ${choices ? "meta.filters.map((f) => ({ name: `f_${f.name}`, label: f.label, value: input.filters?.[f.name] ?? '', options: lists[f.name] ?? [] }))" : '[]'},
    groups: meta.groups.map((g) => ({ value: g.name, label: g.label })),
    totals: meta.totals.map((t) => ({ label: t.label, value: totalText(t.name, data.total.totals[t.name] ?? '0') })),
${
  grouped
    ? `    charts: reportCharts({ report: meta, input, data, digits: TOTAL_DIGITS, label: (group, key) => groupLabel(${choices ? 'options, ' : ''}group, key), query, action: ctx.url(\`\${PREFIX}.report-\${id}\`) }),
    heads: input.group
      ? [{ label: groupName, num: false }, { label: 'Kayıt', num: true }, ...meta.totals.map((t) => ({ label: t.label, num: true }))]
      : columns.map((x) => ({ label: x.label, num: x.digits !== undefined })),
    rows: input.group
      ? groups.map((g) => ({ href: '', cells: [g.label, String(g.count), ...meta.totals.map((t) => totalText(t.name, g.totals[t.name] ?? '0'))] }))
      : `
    : `    charts: [],
    heads: columns.map((x) => ({ label: x.label, num: x.digits !== undefined })),
    rows: `
}data.records.map((d) => ({
          href: ctx.url(\`\${PREFIX}.show\`, { id: d.id }),
          cells: columns.map((x) => (x.digits === undefined ? x.text(d) : num(x.text(d), x.digits))),
        })),
    links: { action: ctx.url(\`\${PREFIX}.report-\${id}\`), export: canExport ? href(\`\${PREFIX}.report-\${id}-export\`) : '' },
  })
}

/** Ekrandaki raporun aynı ölçütlerle CSV hâli */
export const exportReport = (id: ${c.pascal}ReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const ${choices ? '[data, options]' : 'data'} = ${choices ? `await Promise.all([ctx.queries.ask(${reportExportQuery(c)}, input), optionsOf(ctx)])` : `await ctx.queries.ask(${reportExportQuery(c)}, input)`}
${
  grouped
    ? `  if (input.group) {
    const { groups, totals } = reportOf(id)
    return download(
      \`${file}\${id}\`,
      [groups.find((g) => g.name === input.group)?.label ?? '', 'Kayıt', ...totals.map((t) => t.label)],
      groupsOf(input, data${choices ? ', options' : ''}).map((g) => [g.label, String(g.count), ...totals.map((t) => csvNumber(g.totals[t.name] ?? '0'))])
    )
  }
`
    : ''
}  const columns = ${columnsCall}
  return download(\`${file}\${id}\`, columns.map((x) => x.label), recordRows(columns, data.records))
}
`
    : ''
}`
}

export function reportView(c: EntityContext): string {
  return `{{-- ${c.module.name} · ${c.pluralLabel} raporu: ölçütler, grafik, tablo ve toplamlar (üreten: atlas make:entity) --}}
@let(day = (iso) => (iso ? iso.split('-').reverse().join('.') : '…'))
@let(summary = [
  { label: dateLabel, value: values.from || values.to ? day(values.from) + ' – ' + day(values.to) : 'Hepsi' },
  ...filters.filter((f) => f.value).map((f) => ({ label: f.label, value: (f.options.find((o) => o.value === f.value) || f).label })),
  { label: 'Gruplama', value: (groups.find((g) => g.value === values.group) || { label: 'Yok' }).label }
])
@component('ui::components/layout')
  @!component('ui::components/action_pane', {
    tabs: tabs,
    groups: [
      { caption: 'Rapor', items: [{ text: 'Uygula', icon: 'ti ti-refresh', type: 'submit', form: 'report-form', variant: 'primary' }] },
      ...(links.export ? [{ caption: 'Veri', items: [{ text: 'Dışa aktar', icon: 'ti ti-download', href: links.export, attributes: { 'data-turbo': 'false', download: '' } }] }] : [])
    ]
  })
  @!component('ui::components/page_header', { title: title, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)} }, { label: title }], meta: [{ text: count + ' kayıt' }] })
  <form id="report-form" method="GET" action="{{ links.action }}" data-turbo="false">
    @component('ui::components/accordion', { title: 'Ölçütler', open: !rows.length, summary: summary })
      <div class="ax-form-grid">
        @component('ui::components/field_group', { title: 'Dönem' })
          @!component('ui::components/datepicker', { name: 'from', label: dateLabel + ', başlangıç', value: values.from })
          @!component('ui::components/datepicker', { name: 'to', label: dateLabel + ', bitiş', value: values.to })
        @end
        @if(filters.length)
          @component('ui::components/field_group', { title: 'Süzgeç' })
            @each(f in filters)
              @!component('ui::components/select', { name: f.name, label: f.label, value: f.value, options: [{ value: '', label: 'Tümü' }, ...f.options], searchable: f.options.length > 10 })
            @end
          @end
        @end
        @if(groups.length)
          @component('ui::components/field_group', { title: 'Gruplama' })
            @!component('ui::components/select', { name: 'group', label: 'Grupla', value: values.group, options: [{ value: '', label: 'Gruplama yok' }, ...groups] })
            @!component('ui::components/select', { name: 'split', label: 'Grafikte kırılım', value: values.split, options: [{ value: '', label: 'Kırılım yok' }, ...groups.filter((g) => g.value !== values.group)], hint: 'Gruplama seçiliyken her değeri ayrı bir seri olur.' })
          @end
        @end
      </div>
    @end
  </form>
  <div style="height: 12px"></div>
  @if(rows.length)
    @if(totals.length)
      <div class="ax-tiles">
        @each(t in totals)
          @!component('ui::components/stat_card', { title: t.label, value: t.value, icon: 'ti ti-sum' })
        @end
      </div>
      <div style="height: 12px"></div>
    @end
    @if(charts.length)
      <turbo-frame id="report-charts" target="_top">
        <div class="ax-charts">
          @each(chart in charts)
            @!component('ui::components/chart', chart)
          @end
        </div>
      </turbo-frame>
      <div style="height: 12px"></div>
    @end
    @component('ui::components/data_table', { columnFilters: false })
      @slot('header')
        @each(h in heads)
          <th scope="col" class="{{ h.num ? 'ax-num' : '' }}">{{ h.label }}</th>
        @end
      @end
      @each(r in rows)
        <tr>
          @each((v, i) in r.cells)
            <td class="{{ heads[i].num ? 'ax-num' : '' }}">
              @if(i === 0 && r.href)
                <a href="{{ r.href }}">{{ v || 'Aç' }}</a>
              @else
                {{ v }}
              @end
            </td>
          @end
        </tr>
      @end
    @end
  @else
    @!component('ui::components/empty_state', { icon: 'ti ti-chart-bar', title: 'Bu ölçütlerle kayıt yok', description: 'Dönemi genişletin ya da süzgeçleri kaldırıp "Uygula" düğmesine basın.' })
  @end
@end
`
}

export function reportTest(c: EntityContext): string {
  const r = c.output.reports[0]!
  return `/** ${c.pluralLabel} raporlarının girdisi (üreten: atlas make:entity). */
import { expect, it } from 'vitest'
import { ${reportQuery(c)}, ${reportsName(c)} } from '../../contracts/index.ts'
import { ${c.camel}ReportQueryHandlers } from '../../application/${c.name}-reports.ts'

const handlers = ${c.camel}ReportQueryHandlers(${Array(1 + (totalsOf(c).length ? 1 : 0) + (c.features.team ? 1 : 0)).fill('{} as never').join(', ')})
const validate = (input: unknown) => handlers.find((h) => h.query === ${reportQuery(c)})!.validate!(input)

it('her raporun gruplamaları kabul edilir; bilinmeyen rapor, gruplama ve tarih reddedilir', () => {
  for (const r of ${reportsName(c)}) for (const g of r.groups) expect(validate({ report: r.id, group: g.name })).toMatchObject({ group: g.name })
  expect(() => validate({ report: 'yok' })).toThrow()
  expect(() => validate({ report: ${q(r.id)}, group: 'yok' })).toThrow()
  expect(() => validate({ report: ${q(r.id)}, from: '01.02.2026' })).toThrow()
})
`
}
