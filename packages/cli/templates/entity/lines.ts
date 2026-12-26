/**
 * Satırlı belge şablonları: satır tablosu, satır sözleşmesi, saklama, hesap kuralı (domain), form satırları ve
 * birim testi. Başlık kaydının dosyaları index.ts şablonundadır; satırlar oraya buradaki adlarla bağlanır.
 * Yapı elle yazılmış belgelerdeki (purchase talepleri, sales siparişleri) satır tablolarıyla aynıdır.
 */
import { inputType, isNumeric, isTextual, rowType, sqlColumn, dtoType, textFormat, type Field } from '../../src/fields.ts'
import { AMOUNT, type LineTotal } from '../../src/lines.ts'
import { q } from '../../src/naming.ts'
import {
  parentColumn,
  queryName,
  relationFields,
  relationName,
  relationTargets,
  relationVar,
  selectOptions,
  selects,
  selectType,
  type EntityContext,
  type LinesContext,
} from './context.ts'
import { columnValue, inputEntry, inputHelpers, readLine, sample } from './index.ts'
import { choicesQuery } from './access.ts'

const linesOf = (c: EntityContext): LinesContext & { e: EntityContext } => ({ ...c.lines!, e: c.lines!.entity })
const parentId = (c: EntityContext) => `${c.camel}Id`

// --- Migration --------------------------------------------------------------------------------

export function linesTable(c: EntityContext): string[] {
  const { e, amount } = linesOf(c)
  const cols = [
    'id TEXT PRIMARY KEY',
    'company_id TEXT NOT NULL',
    `${parentColumn(c)} TEXT NOT NULL REFERENCES ${c.table} (id)`,
    'sequence INTEGER NOT NULL',
    ...e.fields.map((f) => {
      const table = e.relations[f.name]?.table
      return table ? `${sqlColumn(f)} REFERENCES ${table} (id)` : sqlColumn(f)
    }),
    ...(amount ? [`${AMOUNT} TEXT`] : []),
  ]
  return [
    `CREATE TABLE ${e.table} (\n${cols.map((l) => `  ${l}`).join(',\n')}\n);`,
    `CREATE INDEX ${e.table}_${parentColumn(c)}_ix ON ${e.table} (company_id, ${parentColumn(c)}, sequence);`,
    ...relationFields(e).map((f) => relationIndex(e, f)),
  ]
}

const relationIndex = (e: EntityContext, f: Field) =>
  `CREATE INDEX ${e.table}_${f.column}_ix ON ${e.table} (company_id, ${f.column});`

/** Var olan satır tablosuna ve belgeye eklenen kolonlar. Boş tutar ve toplam okunurken hesaplanır. */
export function alterLines(
  c: EntityContext,
  columns: ReadonlyArray<{ readonly field: Field; readonly sql: string }>,
  added: { readonly amount: boolean }
): string[] {
  const { e } = linesOf(c)
  return [
    ...columns.map((x) => `ALTER TABLE ${e.table} ADD COLUMN ${x.sql};`),
    ...(added.amount ? [`ALTER TABLE ${e.table} ADD COLUMN ${AMOUNT} TEXT;`] : []),
    ...columns.flatMap(({ field: f }) => (f.type === 'relation' ? [relationIndex(e, f)] : [])),
  ]
}
export const alterTotals = (c: EntityContext, totals: readonly LineTotal[]) =>
  totals.map((t) => `ALTER TABLE ${c.table} ADD COLUMN ${t.column} TEXT;`)

// --- Sözleşme ---------------------------------------------------------------------------------

export function lineContracts(c: EntityContext): string {
  const { e, amount } = linesOf(c)
  const options = selects(e)
    .map(
      (f) => `/** ${f.label} seçenekleri */
export const ${selectOptions(e, f)} = [
${f.options!.map((o) => `  { value: ${q(o.value)}, label: ${q(o.label)} },`).join('\n')}
] as const
export type ${selectType(e, f)} = (typeof ${selectOptions(e, f)})[number]['value']

`
    )
    .join('')
  return `/** ${c.label} satırı sözleşmeleri (üreten: atlas make:entity). */

${options}export interface ${e.pascal}Dto {
  readonly id: string
  readonly sequence: number
${e.fields.map((f) => `  readonly ${f.name}: ${dtoType(f, selectType(e, f))}`).join('\n')}${amount ? `\n  /** ${amount.label} */\n  readonly ${AMOUNT}: string` : ''}
}

export interface ${e.pascal}Input {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
${e.fields.map((f) => `  readonly ${f.name}${f.required ? '' : '?'}: ${inputType(f, selectType(e, f))}`).join('\n')}
}
`
}

// --- Hesap kuralı (domain) --------------------------------------------------------------------

/** Kayıtlı satırda null, girdide undefined olabilir. */
function valueType(f: Field): string {
  const type = f.type === 'select' ? f.options!.map((o) => q(o.value)).join(' | ') : inputType(f)
  return f.required || f.type === 'bool' ? type : `${type} | null | undefined`
}

export function domain(c: EntityContext): string {
  const { e, amount, totals } = linesOf(c)
  const by = (name: string) => e.fields.find((f) => f.name === name)!
  const text = (name: string) => {
    const f = by(name)
    if (f.type === 'int') return `String(line.${name}${f.required ? '' : ' ?? 0'})`
    return `line.${name}${f.required ? '' : " || '0'"}`
  }
  const scaleOf = (t: LineTotal) => (t.field === AMOUNT && amount ? 2 : t.type === 'int' ? 0 : 4)
  const imports = [...(amount ? ['computeLine'] : []), ...(amount || totals.length ? ['Quantity'] : []), ...(amount ? ['ratio', 'UnitPrice'] : [])]
  const optional = (f: Field) => (f.required ? '' : '?')
  return `/**
 * ${c.pluralLabel}: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */
${imports.length ? `import { ${imports.join(', ')} } from '@atlas/kernel'\n` : ''}
/** Kuralların gördüğü satır alanları */
export interface ${e.pascal}Values {
${e.fields.map((f) => `  readonly ${f.name}${optional(f)}: ${valueType(f)}`).join('\n')}${amount ? `\n  /** Kayıtlı satırda saklanan tutar */\n  readonly ${AMOUNT}?: string | undefined` : ''}
}
${
  amount
    ? `
/**
 * ${amount.label}: ${by(amount.quantity).label} × ${by(amount.price).label}, kuruşa yarıma yuvarlanır (çekirdeğin satır kuralı).
 * İskonto için \`discount\`, vergi için \`taxRate\` oranı verin; vergi dahil tutar \`payable\` alanındadır.
 * Para birimi yalnızca kuruş basamağını belirler.
 */
export function ${e.camel}Amount(line: ${e.pascal}Values): string {
  return computeLine({
    quantity: Quantity.parse(${text(amount.quantity)}, 'miktar', 4),
    unitPrice: UnitPrice.parse(${text(amount.price)}, 'TRY'),
    taxRate: ratio(0),
  }).net.toDecimalString()
}
`
    : ''
}${
    totals.length
      ? `
const sum = (values: ReadonlyArray<string | number | null | undefined>, scale: number) =>
  values
    .reduce<Quantity>((total, v) => total.add(Quantity.parse(String(v || 0), 'toplam', scale)), Quantity.of(0, 'toplam', scale))
    .toDecimalString()

/** Belgede saklanan toplamlar */
export function ${c.camel}Totals(lines: readonly ${e.pascal}Values[]) {
  return {
${totals
  .map((t) => `    ${t.name}: sum(lines.map(${t.field === AMOUNT && amount ? `(l) => l.${AMOUNT} ?? ${e.camel}Amount(l)` : `(l) => l.${t.field}`}), ${scaleOf(t)}),`)
  .join('\n')}
  }
}
`
      : ''
  }
/**
 * Belge kesinleşmeden önce çalışır (${c.machine ? '"satır ister" işaretli düğmeler' : 'her kaydetmede'}); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function ${c.camel}Problems(lines: readonly ${e.pascal}Values[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push('En az bir satır girin.')
  return problems
}
`
}

// --- Uygulama katmanı -------------------------------------------------------------------------

export function lineApplication(c: EntityContext): string {
  const { e, amount, totals } = linesOf(c)
  const refs = relationFields(e)
  const parent = parentColumn(c)
  const input = `${e.pascal}Input`
  const dtoValue = (f: Field) =>
    f.type === 'select'
      ? `r.${f.column} as ${dtoType(f, selectType(e, f))}`
      : f.type === 'bool'
        ? `r.${f.column} === 1`
        : `r.${f.column}`
  const helpers = inputHelpers(e.fields)
  const domainImports = [...(amount ? [`${e.camel}Amount`] : []), ...(totals.length ? [`${c.camel}Totals`] : [])]
  const contractImports = [...selects(e).map((f) => `type ${selectType(e, f)}`), `type ${e.pascal}Dto`, `type ${input}`]
  const totalType = totals.map((t) => `${t.column}: string | null`).join('; ')
  return `/**
 * ${c.pluralLabel}: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/${c.name}.ts içindedir.
 */
${refs.length ? "import { NotFoundError, ValidationError } from '@atlas/kernel'\n" : ''}import { ID, InputReader, ${e.fields.some(textFormat) ? 'TEXT_FORMATS, ' : ''}type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { ${contractImports.join(', ')} } from '../contracts/index.ts'
${domainImports.length ? `import { ${domainImports.join(', ')} } from '../domain/${c.name}.ts'\n` : ''}
export type ${e.pascal}Row = {
  id: string
  company_id: string
  ${parent}: string
  sequence: number
${e.fields.map((f) => `  ${f.column}: ${rowType(f)}`).join('\n')}${amount ? `\n  ${AMOUNT}: string | null` : ''}
}

const MAX_LINES = 500
${helpers.map((h) => `${h}\n`).join('')}
function to${e.pascal}(r: ${e.pascal}Row): ${e.pascal}Dto {
  const line = {
    id: r.id,
    sequence: r.sequence,
${e.fields.map((f) => `    ${f.name}: ${dtoValue(f)},`).join('\n')}
  }
  return ${amount ? `{ ...line, ${AMOUNT}: r.${AMOUNT} ?? ${e.camel}Amount(line) }` : 'line'}
}

export const find${e.pluralPascal} = async (table: ScopedTable<${e.pascal}Row>, ${parentId(c)}: string): Promise<${e.pascal}Dto[]> =>
  (await table.find({ ${parent}: ${parentId(c)} }, { orderBy: [['sequence', 'asc']] })).map(to${e.pascal})
${
  totals.length
    ? `
/** Sonradan eklenen toplam, eski belgelerde boştur; satırlardan hesaplanır. */
export async function with${c.pascal}Totals<R extends { id: string; ${totalType} }>(
  table: ScopedTable<${e.pascal}Row>,
  rows: R[]
): Promise<R[]> {
  const empty = rows.filter((r) => ${totals.map((t) => `r.${t.column} === null`).join(' || ')})
  if (!empty.length) return rows
  const lines = await table.find(empty.length === 1 ? { ${parent}: empty[0]!.id } : {})
  const byDocument = Map.groupBy(lines, (l) => l.${parent})
  return rows.map((r) => {
    if (!empty.includes(r)) return r
    const totals = ${c.camel}Totals((byDocument.get(r.id) ?? []).map(to${e.pascal}))
    return { ...r, ${totals.map((t) => `${t.column}: r.${t.column} ?? totals.${t.name}`).join(', ')} }
  })
}
`
    : ''
}
/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function read${e.pluralPascal}(input: unknown, r: InputReader): ${input}[] {
  const raw = (input as { lines?: unknown } | null | undefined)?.lines
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: 'satır listesi olmalı' })
    return []
  }
  if (raw.length > MAX_LINES) {
    r.issues.push({ path: 'lines', message: \`en çok \${MAX_LINES} satır olabilir\` })
    return []
  }
  return raw.map((item: unknown, i) => {
    const line = new InputReader(item)
    const value = read${e.pascal}(line)
    r.absorb(\`lines.\${i}\`, line)
    return value
  })
}

function read${e.pascal}(r: InputReader): ${input} {
  const id = r.text('id', { pattern: ID }) || undefined
  ${e.fields.map(readLine).join('\n  ')}
  return {
    ...(id ? { id } : {}),
    ${e.fields.map((f) => inputEntry(f, inputType(f, selectType(e, f)))).join(',\n    ')},
  }
}

const columnsOf = (input: ${input}) => ({
${e.fields.map((f) => `  ${f.column}: ${columnValue(f)},`).join('\n')}${amount ? `\n  ${AMOUNT}: ${e.camel}Amount(input),` : ''}
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function save${e.pluralPascal}(
  table: ScopedTable<${e.pascal}Row>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  ${parentId(c)}: string,
  input: readonly ${input}[]
): Promise<void> {
  const old = new Set((await table.find({ ${parent}: ${parentId(c)} })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ${parent}: ${parentId(c)}, ...values })
  }
  for (const id of old) await table.delete({ id })
}
${
  refs.length
    ? `
/** Satırdaki bağlı kaydı kimliğiyle bulur (infrastructure/adapters/${e.name}-refs.ts). */
export interface ${e.pascal}Refs {
${refs.map((f) => `  ${f.name}(id: string): Promise<unknown>`).join('\n')}
}

/** Satırlardaki bağlantılar var olan kayıtları göstermeli; kayıtlı satırda yalnızca değişen bağlantı denetlenir. */
export async function assert${e.pascal}Refs(
  refs: ${e.pascal}Refs,
  input: readonly ${input}[],
  before: readonly ${e.pascal}Row[] = []
): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const known = new Map<string, boolean>()
  for (const [i, line] of input.entries()) {
    const old = line.id ? before.find((r) => r.id === line.id) : undefined
    const links = [
${refs.map((f) => `      { field: ${q(f.name)}, value: line.${f.name}, old: old?.${f.column}, find: refs.${f.name} },`).join('\n')}
    ]
    for (const { field, value, old: saved, find } of links) {
      if (!value || value === saved) continue
      const key = \`\${field}:\${value}\`
      if (!known.has(key)) {
        const found = await find(value).catch((error: unknown) => {
          if (error instanceof NotFoundError) return undefined
          throw error
        })
        known.set(key, !!found)
      }
      if (!known.get(key)) issues.push({ path: \`lines.\${i}.\${field}\`, message: 'kayıt bulunamadı' })
    }
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}
`
    : ''
}`
}

// --- Controller: form satırları ---------------------------------------------------------------

export function lineController(c: EntityContext): string {
  const { e, amount } = linesOf(c)
  const has = (...types: string[]) => e.fields.some((f) => types.includes(f.type))
  const targets = relationTargets(e)
  const own = targets.flatMap((r) => (r.module ? [] : [r.listQuery]))
  const choices = has('select', 'relation')
  const today = e.fields.some((f) => f.type === 'date' && f.default === 'today')
  const display = (f: Field): string => {
    const v = `l.${f.name}`
    if (f.type === 'select') return `optionLabel(${selectOptions(e, f)}, ${v})`
    if (f.type === 'relation') return `optionLabel(withCurrent(${relationVar(e.relations[f.name]!)}, ${f.required ? v : `${v} ?? ''`}), ${v})`
    if (f.type === 'bool') return `${v} ? 'Evet' : 'Hayır'`
    if (f.type === 'date') return `dmy(${v})`
    if (f.type === 'money') return `money(${v})`
    if (f.type === 'decimal') return `num(${v})`
    if (f.type === 'int') return f.required ? `String(${v})` : `${v} === null ? '' : String(${v})`
    return v
  }
  const formValue = (f: Field) => {
    if (f.type === 'bool') return `${f.name}: l.${f.name} ? 'true' : ''`
    if (f.type === 'int') return `${f.name}: ${f.required ? `String(l.${f.name})` : `l.${f.name} === null ? '' : String(l.${f.name})`}`
    return `${f.name}: l.${f.name}${isTextual(f) || f.required ? '' : " ?? ''"}`
  }
  const inputValue = (f: Field) => {
    if (f.type === 'bool') return `${f.name}: l.${f.name} === 'true'`
    if (isTextual(f)) return `${f.name}: l.${f.name}`
    if (f.type === 'int') return `...(l.${f.name} ? { ${f.name}: Number(l.${f.name}) } : {})`
    return `...(l.${f.name} ? { ${f.name}: l.${f.name} } : {})`
  }
  const defaultValue = (f: Field) =>
    f.default === 'today' && f.type === 'date'
      ? 'localDate(new Date())'
      : q(f.type === 'bool' && f.default === 'false' ? '' : (f.default ?? ''))
  const optionsOf = targets.map((r) => {
    const label =
      r.labels.length > 1 ? `[${r.labels.map((l) => `d.${l}`).join(', ')}].filter(Boolean).join(' · ')` : `d.${r.labels[0]}`
    if (r.module)
      return `const ${relationName(r)}Options = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(${choicesQuery(c)}, { source: ${q(relationName(r))} }))`
    return `const ${relationName(r)}Options = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(${queryName(r, r.listQuery)}, {})).map((d) => ({ value: d.id, label: ${label} || d.id }))
  )`
  })
  const helpers = [
    ...(has('date') ? ["const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')"] : []),
    ...(has('money') || amount
      ? [
          "const money = (v: string | null) =>\n  v === null ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })",
        ]
      : []),
    ...(has('decimal')
      ? ["const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 4 }))"]
      : []),
    ...(choices
      ? [
          'interface Option {\n  readonly value: string\n  readonly label: string\n}',
          "const optionLabel = (options: readonly Option[], value: string | null) =>\n  options.find((o) => o.value === value)?.label ?? ''",
        ]
      : []),
    ...(targets.length
      ? [
          `/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], ...values: string[]): Option[] => [
  ...options,
  ...[...new Set(values)]
    .filter((v) => v && !options.some((o) => o.value === v))
    .map((value) => ({ value, label: 'Listede olmayan kayıt' })),
]`,
          ...optionsOf,
        ]
      : []),
  ]
  const contractImports = [
    ...selects(e).map((f) => selectOptions(e, f)),
    ...new Set(own),
    ...(targets.some((r) => r.module) ? [choicesQuery(c)] : []),
    `type ${e.pascal}Dto`,
    `type ${e.pascal}Input`,
  ]
  const formImports = [...(has('bool') ? ['flag'] : []), 'str']
  const options = e.fields.flatMap((f) =>
    f.type === 'select'
      ? [`      ${f.name}: ${selectOptions(e, f)},`]
      : f.type === 'relation'
        ? [`      ${f.name}: withCurrent(${relationVar(e.relations[f.name]!)}, ...values.map((l) => l.${f.name})),`]
        : []
  )
  return `/** ${c.module.name} · ${c.label} kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
${targets.length ? "import { AuthorizationError } from '@atlas/kernel'\n" : ''}import { ${today ? 'localDate, ' : ''}type HttpRequestContext } from '@atlas/sdk'
import { ${contractImports.join(', ')} } from '../../../contracts/index.ts'
import { ${formImports.join(', ')} } from '../form-errors.ts'

export interface LineValues {
  id: string
  ${e.fields.map((f) => `${f.name}: string`).join('\n  ')}
}
${helpers.length ? `\n${helpers.join('\n')}\n` : ''}
/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  ${e.fields.map((f) => `${f.name}: ${defaultValue(f)}`).join(',\n  ')},
})

/** Formdaki en büyük satır sırası; silinen satırların yeri boş kalır. */
const MAX_INDEX = 5000

/** Alan adları l<sıra>_<alan> biçimindedir. El değmemiş yeni satır kaydedilmez. */
export function readLines(ctx: HttpRequestContext): LineValues[] {
  const count = Math.min(Number(str(ctx.body.lineCount)) || 0, MAX_INDEX)
  const blank = blankLine()
  const untouched = (l: LineValues) =>
    !l.id && (Object.keys(blank) as Array<keyof LineValues>).every((k) => !l[k] || l[k] === blank[k])
  return Array.from({ length: count }, (_v, i) => {
    const at = (name: string) => ctx.body[\`l\${i}_\${name}\`]
    return {
      id: str(at('id')),
      ${e.fields.map((f) => (f.type === 'bool' ? `${f.name}: flag(at(${q(f.name)})) ? 'true' : ''` : `${f.name}: str(at(${q(f.name)}))`)).join(',\n      ')},
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    ${e.fields.map(inputValue).join(',\n    ')},
  })) as ${e.pascal}Input[]

export const lineValues = (lines: readonly ${e.pascal}Dto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    ${e.fields.map(formValue).join(',\n    ')},
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  ${targets.length ? 'ctx' : '_ctx'}: HttpRequestContext,
  values: LineValues[],
  saved: readonly ${e.pascal}Dto[],
  editable: boolean
) {${targets.length ? `\n  const [${targets.map(relationVar).join(', ')}] = await Promise.all([${targets.map((r) => `${relationName(r)}Options(ctx)`).join(', ')}])` : ''}
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, ${AMOUNT}Text: ${amount ? `money(saved.find((s) => s.id === l.id)?.${AMOUNT} ?? null)` : "''"} })),
    cells: saved.map((l) => [${[...e.fields.map(display), ...(amount ? [`money(l.${AMOUNT})`] : [])].join(', ')}]),
    options: {${options.length ? `\n${options.join('\n')}\n    ` : ''}},
  }
}
`
}

// --- Görünümler -------------------------------------------------------------------------------

const WIDTH: Partial<Record<Field['type'], number>> = {
  relation: 220,
  text: 180,
  textarea: 220,
  select: 150,
  date: 150,
  int: 90,
  decimal: 110,
  money: 120,
}

/** Satırlar bölümü: düzenlenen belgede form satırları, kilitli belgede metin tablosu. */
export function linesView(c: EntityContext): string {
  const { e, amount, totals, label } = linesOf(c)
  const th = (f: Field, width: boolean) => {
    const w = width && WIDTH[f.type] ? ` style="min-width: ${WIDTH[f.type]}px"` : ''
    return `          <th scope="col"${isNumeric(f) ? ' class="ax-num"' : ''}${w}>${f.label}${width && f.required && f.type !== 'bool' ? ' <span class="ax-field__req" aria-hidden="true">*</span>' : ''}</th>`
  }
  const amountHead = amount ? `\n          <th scope="col" class="ax-num">${amount.label}</th>` : ''
  const partial = q(`${c.module.id}::${c.plural}/_line`)
  return `{{-- ${c.module.name} · ${c.label} satırları (üreten: atlas make:entity). Satır ekleme ve silme: axLineRows (packages/ui/js) --}}
@component('ui::components/accordion', { title: ${q(label)}, open: true, summary: editable ? [] : [{ label: 'Satır', value: String(lines.cells.length) }] })
  @if(err('lines'))
    @!component('ui::components/alert', { variant: 'danger', message: err('lines'), layout: 'singleline' })
  @end
  @if(editable)
    <div x-data="axLineRows()" @input="touched = true" @change="touched = true" data-testid="document-lines">
      <input type="hidden" name="lineCount" value="{{ lines.rows.length }}" x-ref="count" />
      @component('ui::components/data_table', { columnFilters: false, class: 'ax-lines' })
        @slot('header')
${e.fields.map((f) => th(f, true)).join('\n')}${amountHead}
          <th scope="col"><span class="sr-only">İşlemler</span></th>
        @end
        @each((l, i) in lines.rows)
          @include(${partial})
        @end
      @end
      <template x-ref="blank">
        @each(l in [lines.blank])
          @let(i = '__i__')
          @include(${partial})
        @end
      </template>
      <div style="margin-top: 8px">
        @!component('ui::components/button', { variant: 'secondary', size: 'sm', icon: 'ti ti-plus', text: 'Satır ekle', attributes: { '@click': 'addLine()', 'data-testid': 'add-line' } })
      </div>${
        amount || totals.length
          ? `
      <p class="ax-muted" style="margin: 8px 0 0" x-show="touched" x-cloak>${amount && totals.length ? 'Tutar ve toplamlar' : amount ? 'Tutar' : 'Toplamlar'} kaydedince yeniden hesaplanır.</p>`
          : ''
      }
    </div>
  @elseif(lines.cells.length)
    @component('ui::components/data_table', { columnFilters: false })
      @slot('header')
${e.fields.map((f) => th(f, false)).join('\n')}${amountHead}
      @end
      @each(cells in lines.cells)
        <tr>
${[...e.fields.map(isNumeric), ...(amount ? [true] : [])].map((num, i) => `          <td${num ? ' class="ax-num"' : ''}>{{ cells[${i}] }}</td>`).join('\n')}
        </tr>
      @end
    @end
  @else
    <p class="ax-muted" style="margin: 0">Satır yok.</p>
  @end${
    totals.length
      ? `
  @if(totals)
    <div style="display: flex; justify-content: flex-end; margin-top: 16px">
      @!component('ui::components/totals', { rows: totals.rows, grand: totals.grand })
    </div>
  @end`
      : ''
  }
@end
`
}

/** Tek form satırı; "Satır ekle" aynı parçayı __i__ sırasıyla kopyalar. */
export function lineView(c: EntityContext): string {
  const { e, amount } = linesOf(c)
  const cell = (f: Field) => {
    if (f.type === 'bool')
      return `<label class="ax-check"><input type="checkbox" name="l{{ i }}_${f.name}" value="true" aria-label="${f.label}" {{ l.${f.name} === 'true' ? 'checked' : '' }} /></label>`
    const props = `name: 'l' + i + '_${f.name}', value: l.${f.name}, size: 'sm', error: err('lines.' + i + '.${f.name}')`
    const aria = (more = '') => `attributes: { 'aria-label': ${q(f.label)}${more} }`
    switch (f.type) {
      case 'relation':
        return `@!component('ui::components/select', { ${props}, options: lines.options.${f.name}, searchable: true })`
      case 'select':
        return `@!component('ui::components/select', { ${props}, options: lines.options.${f.name}, ${aria()} })`
      case 'date':
        return `@!component('ui::components/datepicker', { ${props} })`
      case 'int':
        return `@!component('ui::components/input', { ${props}, type: 'number', step: '1', min: '0', ${aria()} })`
      case 'decimal':
      case 'money':
        return `@!component('ui::components/input', { ${props}, inputmode: 'decimal', ${aria()} })`
      default:
        return `@!component('ui::components/input', { ${props}, ${aria()} })`
    }
  }
  return `{{-- ${c.label} satırı: l satırın değerleri, i sırası (üreten: atlas make:entity) --}}
<tr>
${e.fields
  .map(
    (f, n) => `  <td${isNumeric(f) ? ' class="ax-num"' : ''}>${n === 0 ? `\n    <input type="hidden" name="l{{ i }}_id" value="{{ l.id }}" />` : ''}
    ${cell(f)}
  </td>`
  )
  .join('\n')}${amount ? `\n  <td class="ax-num"><span x-show="!touched">{{ l.${AMOUNT}Text }}</span></td>` : ''}
  <td style="text-align: right">
    @!component('ui::components/button', { variant: 'subtle', size: 'sm', icon: 'ti ti-trash', attributes: { '@click': 'removeLine($el)', 'aria-label': 'Satırı sil', 'title': 'Satırı sil' } })
  </td>
</tr>
`
}

// --- Test -------------------------------------------------------------------------------------

export function lineTest(c: EntityContext): string {
  const { e, amount, totals } = linesOf(c)
  const required = e.fields.filter((f) => f.required && f.type !== 'bool')
  const value = (f: Field) => (isNumeric(f) ? (f.type === 'int' ? '2' : q(amount?.price === f.name ? '10.25' : '2')) : sample(f))
  const valid = e.fields.map((f) => `${f.name}: ${value(f)}`).join(', ')
  const expected = (field: string) => {
    const f = e.fields.find((x) => x.name === field)
    if (!f || (amount && field === AMOUNT)) {
      const price = e.fields.find((x) => x.name === amount!.price)!
      const cents = price.type === 'int' ? 400 : 2050
      return { one: (cents / 100).toFixed(2), two: ((cents * 2) / 100).toFixed(2) }
    }
    const [n, scale] = [amount?.price === f.name && f.type !== 'int' ? 10.25 : 2, f.type === 'int' ? 0 : 4]
    return { one: n.toFixed(scale), two: (n * 2).toFixed(scale) }
  }
  const imports = [...(amount ? [`${e.camel}Amount`] : []), ...(totals.length ? [`${c.camel}Totals`] : []), `${c.camel}Problems`]
  return `/** ${c.pluralLabel}: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { read${e.pluralPascal} } from '../../application/${e.name}.ts'
import { ${imports.join(', ')} } from '../../domain/${c.name}.ts'

const LINE = { ${valid} } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = read${e.pluralPascal}({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe(${q(`${c.module.id} · ${c.label} satırları`)}, () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })
${
  required.length
    ? `
  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining([${required.map((f) => q(`lines.1.${f.name}`)).join(', ')}]))
  })
`
    : ''
}${
    amount || totals.length
      ? `
  it('tutar ve toplamlar', () => {
${amount ? `    expect(${e.camel}Amount(LINE)).toBe(${q(expected(AMOUNT).one)})\n` : ''}${
          totals.length
            ? `    expect(${c.camel}Totals([LINE, LINE])).toEqual({ ${totals.map((t) => `${t.name}: ${q(expected(t.field).two)}`).join(', ')} })\n`
            : ''
        }  })
`
      : ''
  }
  it('satırsız belge tam değildir', () => {
    expect(${c.camel}Problems([])).toHaveLength(1)
    expect(${c.camel}Problems([LINE])).toEqual([])
  })
})
`
}
