/**
 * make:entity şablonları (Mimari Kitapçık 9.4, Modül Kitapçığı "Module builder"): bir kayıt türü
 * için migration, sözleşmeler, komut ve sorgu işleyicileri, controller, liste/kayıt/silme ekranları
 * ve birim testi. Kalıp contacts "Cari grupları" ve sales "Kayıp nedenleri" ekranlarıdır.
 */
import {
  dtoType,
  inputType,
  isNumeric,
  isTextual,
  keyField,
  rowType,
  sqlColumn,
  titleField,
  type Field,
} from '../../src/fields.ts'
import type { Machine } from '../../src/machine.ts'
import { lowerFirst, pascal, q } from '../../src/naming.ts'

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
}

const perm = (c: EntityContext, action: string) => `${c.module.id}.${c.name}.${action}`
const msg = (c: EntityContext, verb: string) => `${c.module.id}.${verb}-${c.name}.v1`
const msgs = (c: EntityContext, verb: string) => `${c.module.id}.${verb}-${c.plural}.v1`
/** Geçiş komutunun TS adı: ActivateWarehouse */
export const transitionCommand = (c: EntityContext, id: string) => `${pascal(id)}${c.pascal}`
const statusType = (c: EntityContext) => `${c.pascal}Status`
const machineName = (c: EntityContext) => `${c.pascal}Machine`

// --- Migration --------------------------------------------------------------------------------

export function migration(c: EntityContext): string {
  const cols = [
    'id TEXT PRIMARY KEY',
    'company_id TEXT NOT NULL',
    ...c.fields.map(sqlColumn),
    ...(c.machine ? [`status TEXT NOT NULL DEFAULT '${c.machine.initial}'`] : []),
    'version INTEGER NOT NULL DEFAULT 1',
    'created_at TEXT NOT NULL',
    'updated_at TEXT NOT NULL',
  ]
  const code = c.fields.find((f) => f.type === 'code')
  const index = code
    ? `CREATE UNIQUE INDEX ${c.table}_${code.column}_uq ON ${c.table} (company_id, ${code.column});`
    : `CREATE INDEX ${c.table}_company_ix ON ${c.table} (company_id);`
  return `-- ${c.module.id} · ${c.pluralLabel} (üreten: atlas make:entity)
CREATE TABLE ${c.table} (
${cols.map((l) => `  ${l}`).join(',\n')}
);
${index}${c.machine ? `\nCREATE INDEX ${c.table}_status_ix ON ${c.table} (company_id, status);` : ''}
`
}

// --- Sözleşmeler ------------------------------------------------------------------------------

export function contracts(c: EntityContext): string {
  const dto = c.fields.map((f) => `  readonly ${f.name}: ${dtoType(f)}`).join('\n')
  const input = c.fields.map((f) => `  readonly ${f.name}${f.required ? '' : '?'}: ${inputType(f)}`).join('\n')
  const m = c.machine
  const machine = m
    ? `
export type ${statusType(c)} = ${m.states.map((st) => q(st.id)).join(' | ')}

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ${machineName(c)} = {
  initial: ${q(m.initial)},
  states: [
${m.states.map((st) => `    { id: ${q(st.id)}, label: ${q(st.label)} },`).join('\n')}
  ],
  transitions: [
${m.transitions.map((t) => `    { id: ${q(t.id)}, label: ${q(t.label)}, from: [${t.from.map(q).join(', ')}], to: ${q(t.to)} },`).join('\n')}
  ],
} as const satisfies {
  initial: ${statusType(c)}
  states: ReadonlyArray<{ id: ${statusType(c)}; label: string }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ${statusType(c)}[]; to: ${statusType(c)} }>
}
${m.transitions
  .map(
    (t) => `
/** İzin: ${perm(c, t.id)}. ${t.label}: ${t.from.join(' | ')} → ${t.to} */
export const ${transitionCommand(c, t.id)} = defineCommand<{ readonly id: string; readonly version: number }, ${c.pascal}Dto>(
  ${q(`${c.module.id}.${t.id}-${c.name}.v1`)}
)`
  )
  .join('\n')}
`
    : ''
  return `/** ${c.pluralLabel} sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface ${c.pascal}Dto {
  readonly id: string
${dto}${m ? `\n  readonly status: ${statusType(c)}` : ''}
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ${c.pascal}Input {
${input}
}

/** İzin: ${perm(c, 'read')} */
export const List${c.pluralPascal} = defineQuery<Record<string, never>, ${c.pascal}Dto[]>(${q(msgs(c, 'list'))})
/** İzin: ${perm(c, 'read')} */
export const Get${c.pascal} = defineQuery<{ readonly id: string }, ${c.pascal}Dto>(${q(msg(c, 'get'))})
/** İzin: ${perm(c, 'create')} */
export const Create${c.pascal} = defineCommand<${c.pascal}Input, ${c.pascal}Dto>(${q(msg(c, 'create'))})
/** İzin: ${perm(c, 'update')}. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const Update${c.pascal} = defineCommand<
  ${c.pascal}Input & { readonly id: string; readonly version: number },
  ${c.pascal}Dto
>(${q(msg(c, 'update'))})
/** İzin: ${perm(c, 'delete')} */
export const Delete${c.pascal} = defineCommand<{ readonly id: string }, void>(${q(msg(c, 'delete'))})
${machine}`
}

// --- Uygulama katmanı -------------------------------------------------------------------------

export function readLine(f: Field): string {
  const req = f.required ? 'required: true, ' : ''
  switch (f.type) {
    case 'code':
      return `const ${f.name} = (r.text(${q(f.name)}, { ${req}max: 30 }) ?? '').toUpperCase()
  if (${f.name} && !CODE.test(${f.name})) r.issues.push({ path: ${q(f.name)}, message: 'büyük harf, rakam, - ve _' })`
    case 'text':
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}max: 200 }) ?? ''`
    case 'textarea':
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}max: 2000 }) ?? ''`
    case 'bool':
      return `const ${f.name} = r.bool(${q(f.name)}) ?? false`
    case 'int':
      return `const ${f.name} = r.int(${q(f.name)}, { ${req}min: 0 })`
    case 'date':
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined`
    default:
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined`
  }
}

/** Girdi nesnesindeki değer: zorunlu olmayan sayı ve tarihler verilmemişse yazılmaz. */
export function inputEntry(f: Field): string {
  if (isTextual(f) || f.type === 'bool') return `${f.name}`
  if (f.required) return `${f.name}: ${f.name} as ${inputType(f)}`
  return `...(${f.name} !== undefined ? { ${f.name} } : {})`
}

function columnValue(f: Field): string {
  if (isTextual(f)) return `input.${f.name}${f.required ? '' : " ?? ''"}`
  if (f.type === 'bool') return `input.${f.name} ? 1 : 0`
  return f.required ? `input.${f.name}` : `input.${f.name} ?? null`
}

function dtoValue(f: Field): string {
  return f.type === 'bool' ? `r.${f.column} === 1` : `r.${f.column}`
}

/** readLine'ın kullandığı desen sabitleri. */
export function inputHelpers(fields: readonly Field[]): string[] {
  return [
    ...(fields.some((f) => f.type === 'code') ? ['const CODE = /^[A-Z0-9_-]+$/'] : []),
    ...(fields.some((f) => f.type === 'decimal' || f.type === 'money')
      ? ['const DECIMAL = /^-?\\d{1,13}([.,]\\d{1,4})?$/']
      : []),
    ...(fields.some((f) => f.type === 'date') ? ['const DATE = /^\\d{4}-\\d{2}-\\d{2}$/'] : []),
  ]
}

export function application(c: EntityContext): string {
  const code = c.fields.find((f) => f.type === 'code')
  const key = keyField(c.fields)
  const helpers = inputHelpers(c.fields)
  const rowFields = c.fields.map((f) => `  ${f.column}: ${rowType(f)}`).join('\n')
  const columns = c.fields.map((f) => `    ${f.column}: ${columnValue(f)},`).join('\n')
  const unique = code
    ? `
/** ${code.label} şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<${c.pascal}Row>, value: string, selfId?: string) {
  const clash = await table.findOne({ ${code.column}: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError('Geçersiz girdi', [{ path: ${q(code.name)}, message: 'bu kod kullanılıyor' }])
}
`
    : ''
  const order = key ? `[[${q(key.column)}, 'asc']]` : `[['created_at', 'desc']]`
  const m = c.machine
  const needsValidation = !!code || !!m
  const machineImports = m
    ? [...m.transitions.map((t) => transitionCommand(c, t.id)), machineName(c), `type ${statusType(c)}`]
    : []
  const contractImports = [
    `Create${c.pascal}`,
    `Delete${c.pascal}`,
    `Get${c.pascal}`,
    `List${c.pluralPascal}`,
    `Update${c.pascal}`,
    ...machineImports,
    `type ${c.pascal}Dto`,
    `type ${c.pascal}Input`,
  ]
  const machineHelpers = m
    ? `
const statusLabel = (id: string) => ${machineName(c)}.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: ${c.pascal}Row) {
  if (row.status !== ${machineName(c)}.initial)
    throw new ValidationError(
      \`Yalnızca "\${statusLabel(${machineName(c)}.initial)}" durumundaki kayıt değiştirilebilir (şu an: \${statusLabel(row.status)}).\`,
      []
    )
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<${c.pascal}Row>,
  command: CommandHandlerRegistration<{ id: string; version: number }, ${c.pascal}Dto>['command'],
  id: (typeof ${machineName(c)}.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, ${c.pascal}Dto> {
  const step = ${machineName(c)}.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: \`${c.module.id}.${c.name}.\${id}\` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(\`"\${step.label}" bu durumda yapılamaz (şu an: \${statusLabel(before.status)}).\`, [])
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return to${c.pascal}({ ...before, ...patch, version })
    },
  }
}
`
    : ''
  return `/**
 * ${c.pluralLabel}: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ${needsValidation ? 'NotFoundError, ValidationError' : 'NotFoundError'} } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  ${contractImports.join(',\n  ')},
} from '../contracts/index.ts'

export type ${c.pascal}Row = {
  id: string
  company_id: string
${rowFields}${m ? '\n  status: string' : ''}
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: ${q(perm(c, 'read'))} } as const
const CREATE = { permission: ${q(perm(c, 'create'))} } as const
const UPDATE = { permission: ${q(perm(c, 'update'))} } as const
const DELETE = { permission: ${q(perm(c, 'delete'))} } as const
const RESOURCE = ${q(`${c.module.id}.${c.name}`)}
${helpers.join('\n')}

export function to${c.pascal}(r: ${c.pascal}Row): ${c.pascal}Dto {
  return {
    id: r.id,
${c.fields.map((f) => `    ${f.name}: ${dtoValue(f)},`).join('\n')}${m ? `\n    status: r.status as ${statusType(c)},` : ''}
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar \`r.issues\` içinde toplanır. */
export function read${c.pascal}Input(r: InputReader): ${c.pascal}Input {
  ${c.fields.map(readLine).join('\n  ')}
  return {
    ${c.fields.map(inputEntry).join(',\n    ')},
  }
}

const columnsOf = (input: ${c.pascal}Input) => ({
${columns}
})
${unique}${machineHelpers}
export function ${c.camel}QueryHandlers(table: ScopedTable<${c.pascal}Row>) {
  const list: QueryHandlerRegistration<Record<string, never>, ${c.pascal}Dto[]> = {
    query: List${c.pluralPascal},
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: ${order} })).map(to${c.pascal})
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ${c.pascal}Dto> = {
    query: Get${c.pascal},
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})
      return to${c.pascal}(row)
    },
  }
  return [list, get]
}

export function ${c.camel}CommandHandlers(table: ScopedTable<${c.pascal}Row>) {
  const create: CommandHandlerRegistration<${c.pascal}Input, ${c.pascal}Dto> = {
    command: Create${c.pascal},
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = read${c.pascal}Input(r)
      r.done()
      return value
    },
    async handle(input, ctx) {${code ? `\n      await assertUnique(table, input.${code.name})` : ''}
      const now = ctx.now().toISOString()
      const row: ${c.pascal}Row = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),${m ? `\n        status: ${machineName(c)}.initial,` : ''}
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return to${c.pascal}(row)
    },
  }

  const update: CommandHandlerRegistration<${c.pascal}Input & { id: string; version: number }, ${c.pascal}Dto> = {
    command: Update${c.pascal},
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = read${c.pascal}Input(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})${m ? '\n      assertEditable(before)' : ''}${code ? `\n      await assertUnique(table, input.${code.name}, before.id)` : ''}
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return to${c.pascal}({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: Delete${c.pascal},
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})${m ? '\n      assertEditable(row)' : ''}
      await table.delete({ id: row.id })
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove${m ? m.transitions.map((t) => `, transition(table, ${transitionCommand(c, t.id)}, ${q(t.id)})`).join('') : ''}]
}
`
}

// --- Controller -------------------------------------------------------------------------------

function displayValue(f: Field, v: string): string {
  if (f.type === 'bool') return `${v} ? 'Evet' : 'Hayır'`
  if (f.type === 'date') return `dmy(${v})`
  if (f.type === 'money') return `money(${v})`
  if (f.type === 'decimal') return `num(${v})`
  if (f.type === 'int') return `${v} === null ? '' : String(${v})`
  return v
}

export function controller(c: EntityContext): string {
  const key = keyField(c.fields)
  const title = titleField(c.fields)
  const listed = c.fields.filter((f) => f.type !== 'textarea').slice(0, 6)
  const needs = (t: string) => listed.some((f) => f.type === t)
  const fmt = [
    ...(needs('date') ? ["const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')"] : []),
    ...(needs('money')
      ? [
          "const money = (v: string | null) =>\n  v === null ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })",
        ]
      : []),
    ...(needs('decimal')
      ? [
          "const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 4 }))",
        ]
      : []),
  ]
  const formValue = (f: Field) => {
    if (f.type === 'bool') return `${f.name}: d.${f.name} ? 'true' : ''`
    if (isTextual(f)) return `${f.name}: d.${f.name}`
    if (f.type === 'int') return `${f.name}: d.${f.name} === null ? '' : String(d.${f.name})`
    return `${f.name}: d.${f.name} ?? ''`
  }
  const m = c.machine
  const M = machineName(c)
  const inputValue = (f: Field) => {
    if (f.type === 'bool') return `${f.name}: v.${f.name} === 'true'`
    if (isTextual(f)) return `${f.name}: v.${f.name}`
    if (f.type === 'int') return `...(v.${f.name} ? { ${f.name}: Number(v.${f.name}) } : {})`
    return `...(v.${f.name} ? { ${f.name}: v.${f.name} } : {})`
  }
  return `/** ${c.module.name} · ${c.pluralLabel}: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ${[
    `Create${c.pascal}`,
    `Delete${c.pascal}`,
    `Get${c.pascal}`,
    `List${c.pluralPascal}`,
    `Update${c.pascal}`,
    ...(m ? [...m.transitions.map((t) => transitionCommand(c, t.id)), M] : []),
    `type ${c.pascal}Dto`,
    `type ${c.pascal}Input`,
  ].join(',\n  ')},
} from '../../../contracts/index.ts'
import { ${[...(c.fields.some((f) => f.type === 'bool') ? ['flag'] : []), 'formFailure', ...(c.fields.some((f) => f.type !== 'bool') ? ['str'] : []), 'type FormFailure'].join(', ')} } from '../form-errors.ts'

const PREFIX = ${q(c.plural)}
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can(${q(perm(c, 'create'))}), ctx.can(${q(perm(c, 'update'))}), ctx.can(${q(perm(c, 'delete'))})])
${fmt.join('\n')}${
    m
      ? `
const statusLabel = (id: string) => ${M}.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
${m.transitions.map((t) => `  ${q(t.id)}: ${transitionCommand(c, t.id)},`).join('\n')}
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ${c.pascal}Dto) {
  const index = ${M}.states.findIndex((st) => st.id === record.status)
  const allowed = await Promise.all(${M}.transitions.map((t) => ctx.can(\`${c.module.id}.${c.name}.\${t.id}\`)))
  return {
    steps: ${M}.states.map((st, i) => ({
      label: st.label,
      state: i < index ? 'done' : i === index ? 'current' : 'todo',
    })),
    badge: { text: statusLabel(record.status), variant: record.status === ${M}.initial ? 'info' : 'neutral' },
    actions: ${M}.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          disabled: !ready,
          title: ready ? t.label : \`Bu durumda yapılamaz (şu an: \${statusLabel(record.status)})\`,
        }
      }),
  }
}
`
      : ''
  }

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate]] = await Promise.all([ctx.queries.ask(List${c.pluralPascal}, {}), can(ctx)])
  return respond.view(${q(`${c.module.id}::${c.plural}/index`)}, {
    canCreate,
    rows: rows.map((d) => ({
      id: d.id,
      cells: [${[...listed.map((f) => displayValue(f, `d.${f.name}`)), ...(m ? ['statusLabel(d.status)'] : [])].join(', ')}],
    })),
    links: { create: ctx.url(\`\${PREFIX}.new\`), show: (id: string) => ctx.url(\`\${PREFIX}.show\`, { id }) },
  })
}

interface Values {
  ${c.fields.map((f) => `${f.name}: string`).join('\n  ')}
}

async function form(
  ctx: HttpRequestContext,
  record: ${c.pascal}Dto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)${
    m
      ? `
  const open = !record || record.status === ${M}.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }`
      : ''
  }
  return respond.view(
    ${q(`${c.module.id}::${c.plural}/form`)},
    {
      record: record ?? null,
      title: record ? ${title ? `record.${title.name}` : q(c.label)} : ${q(`Yeni ${lowerFirst(c.label)}`)},
      number: record ? ${key ? `record.${key.name}` : "''"} : '',
      values,
      editable: record ? canUpdate${m ? ' && open' : ''} : canCreate,
      deletable: !!record && canDelete${m ? ' && open' : ''},${m ? '\n      ...flow,' : ''}
      ...extra,
      links: {
        index: ctx.url(\`\${PREFIX}.index\`),
        action: record ? ctx.url(\`\${PREFIX}.update\`, { id: record.id }) : ctx.url(\`\${PREFIX}.store\`),
        remove: record ? ctx.url(\`\${PREFIX}.delete\`, { id: record.id }) : '',${
          m ? `\n        act: (t: string) => (record ? ctx.url(\`\${PREFIX}.\${t}\`, { id: record.id }) : ''),` : ''
        }
      },
    },
    status
  )
}

const valuesOf = (d: ${c.pascal}Dto): Values => ({
  ${c.fields.map(formValue).join(',\n  ')},
})

const read = (ctx: HttpRequestContext): Values => ({
  ${c.fields.map((f) => (f.type === 'bool' ? `${f.name}: flag(ctx.body.${f.name}) ? 'true' : ''` : `${f.name}: str(ctx.body.${f.name})`)).join(',\n  ')},
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ${c.fields.map(inputValue).join(',\n    ')},
  }) as ${c.pascal}Input

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(Create${c.pascal}, inputOf(v))
    return respond.redirect(\`\${ctx.url(\`\${PREFIX}.show\`, { id: record.id })}?saved=1\`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(Update${c.pascal}, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(\`\${ctx.url(\`\${PREFIX}.show\`, { id: record.id })}?saved=1\`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })
  return respond.view(${q(`${c.module.id}::${c.plural}/delete`)}, {
    record,
    title: ${title ? `record.${title.name}` : q(c.label)},
    links: {
      show: ctx.url(\`\${PREFIX}.show\`, { id: record.id }),
      destroy: ctx.url(\`\${PREFIX}.destroy\`, { id: record.id }),
    },
  })
}

${
  m
    ? `/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
      })
      return respond.redirect(\`\${ctx.url(\`\${PREFIX}.show\`, { id: record.id })}?saved=1\`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

`
    : ''
}export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(Delete${c.pascal}, { id: ctx.params.id! })
    return respond.redirect(ctx.url(\`\${PREFIX}.index\`))
  } catch (error) {
    const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
`
}

// --- Görünümler -------------------------------------------------------------------------------

export function listView(c: EntityContext): string {
  const listed = c.fields.filter((f) => f.type !== 'textarea').slice(0, 6)
  const head = listed
    .map((f) => `        <th scope="col"${isNumeric(f) ? ' class="ax-num"' : ''}>${f.label}</th>`)
    .join('\n')
    .concat(c.machine ? '\n        <th scope="col">Durum</th>' : '')
  const cells = listed
    .map((f, i) => {
      const cls = isNumeric(f)
        ? ' class="ax-num"'
        : f.type === 'code' || f.type === 'date'
          ? ' style="white-space: nowrap"'
          : ''
      const value = i === 0 ? `<a href="{{ links.show(r.id) }}">{{ r.cells[0] || 'Aç' }}</a>` : `{{ r.cells[${i}] }}`
      return `          <td${cls}>${value}</td>`
    })
    .join('\n')
    .concat(
      c.machine
        ? `\n          <td>\n            @!component('ui::components/badge', { text: r.cells[${listed.length}], variant: 'neutral' })\n          </td>`
        : ''
    )
  return `{{-- ${c.module.name} · ${c.pluralLabel} (üreten: atlas make:entity) --}}
@component('ui::components/layout')
  @!component('ui::components/action_pane', {
    tabs: [{ label: ${q(c.pluralLabel)}, active: true }],
    groups: canCreate ? [{ caption: 'Kayıt', items: [{ text: ${q(`Yeni ${lowerFirst(c.label)}`)}, icon: 'ti ti-plus', variant: 'primary', href: links.create }] }] : []
  })
  @!component('ui::components/page_header', { title: ${q(c.pluralLabel)}, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)} }], meta: [{ text: rows.length + ' kayıt' }] })
  @if(rows.length)
    @component('ui::components/data_table', {})
      @slot('header')
${head}
      @end
      @each(r in rows)
        <tr>
${cells}
        </tr>
      @end
    @end
  @else
    @!component('ui::components/empty_state', { icon: ${q(c.icon)}, title: 'Henüz kayıt yok', description: ${q(`İlk kaydı "Yeni ${lowerFirst(c.label)}" düğmesiyle açın.`)} })
  @end
@end
`
}

function formControl(f: Field): string {
  const common = `name: ${q(f.name)}, label: ${q(f.label)}, value: values.${f.name}, error: err(${q(f.name)})${f.required ? ', required: true' : ''}`
  switch (f.type) {
    case 'textarea':
      return `@!component('ui::components/textarea', { ${common}, rows: 3, readonly: !editable })`
    case 'bool':
      return `@!component('ui::components/switch', { name: ${q(f.name)}, value: 'true', checked: values.${f.name} === 'true', label: ${q(f.label)}, disabled: !editable })`
    case 'date':
      return `@!component('ui::components/datepicker', { ${common}, disabled: !editable })`
    case 'int':
      return `@!component('ui::components/input', { ${common}, type: 'number', step: '1', min: '0', readonly: !editable })`
    case 'decimal':
    case 'money':
      return `@!component('ui::components/input', { ${common}, inputmode: 'decimal', readonly: !editable })`
    case 'code':
      return `@!component('ui::components/input', { ${common}, hint: 'Büyük harf, rakam, - ve _', readonly: !editable })`
    default:
      return `@!component('ui::components/input', { ${common}, readonly: !editable })`
  }
}

export function formView(c: EntityContext): string {
  const main = c.fields.filter((f) => f.type !== 'textarea')
  const notes = c.fields.filter((f) => f.type === 'textarea')
  const group = (title: string, fields: readonly Field[]) =>
    fields.length
      ? `        @component('ui::components/field_group', { title: ${q(title)} })
${fields.map((f) => `          ${formControl(f)}`).join('\n')}
        @end`
      : ''
  return `{{-- ${c.module.name} · ${c.label} kaydı (üreten: atlas make:entity) --}}
@let(err = (k) => failure && failure.fields[k])
@component('ui::components/layout')
  @!component('ui::components/action_pane', {
    backUrl: links.index,
    tabs: [{ label: record ? ${q(c.label)} : ${q(`Yeni ${lowerFirst(c.label)}`)}, active: true }],
    groups: [...(editable || deletable ? [{ caption: 'Kayıt', items: [...(editable ? [{ text: 'Kaydet', icon: 'ti ti-device-floppy', variant: 'primary', type: 'submit', form: 'record-form' }, { text: 'Vazgeç', icon: 'ti ti-x', href: links.index }] : []), ...(deletable ? [{ text: 'Sil', icon: 'ti ti-trash', variant: 'danger', href: links.remove }] : [])] }] : [])${
      c.machine
        ? `, ...(actions.length ? [{ caption: 'Süreç', items: actions.map((a) => ({ text: a.text, icon: 'ti ti-arrow-right', type: 'submit', form: 'act-' + a.id, disabled: a.disabled, attributes: { title: a.title } })) }] : [])`
        : ''
    }]
  })${
    c.machine
      ? `
  @if(record)
    @each(a in actions)
      <form id="act-{{ a.id }}" method="POST" action="{{ links.act(a.id) }}" data-turbo="false" hidden>
        {{ csrfField() }}
        <input type="hidden" name="version" value="{{ record.version }}" />
      </form>
    @end
  @end
  @!component('ui::components/page_header', { title: title, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)}, url: links.index }, { label: record ? (number || title) : 'Yeni' }] })
  @if(record)
    @!component('ui::components/record_header', { number: number, title: title, badge: badge, steps: steps })
  @end`
      : `
  @!component('ui::components/page_header', { title: title, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)}, url: links.index }, { label: record ? (number || title) : 'Yeni' }] })`
  }
  @include(${q(`${c.module.id}::partials/_messages`)})
  <form id="record-form" method="POST" action="{{ links.action }}" data-turbo="false">
    {{ csrfField() }}
    @if(record)
      <input type="hidden" name="version" value="{{ record.version }}" />
    @end
    @component('ui::components/accordion', { title: 'Genel', open: true })
      <div class="ax-form-grid">
${[group(c.label, main), group('Notlar', notes)].filter(Boolean).join('\n')}
      </div>
    @end
  </form>
@end
`
}

export function deleteView(c: EntityContext): string {
  const summary = c.fields
    .filter((f) => isTextual(f) && f.type !== 'textarea')
    .slice(0, 3)
    .map((f) => `{ label: ${q(f.label)}, value: record.${f.name} || '–' }`)
  return `{{-- ${c.module.name} · ${c.label} silme onayı (üreten: atlas make:entity) --}}
@component('ui::components/layout')
  @!component('ui::components/action_pane', {
    backUrl: links.show,
    tabs: [{ label: 'Sil', active: true }],
    groups: [{ caption: 'Kayıt', items: [{ text: 'Kalıcı olarak sil', icon: 'ti ti-trash', variant: 'danger', type: 'submit', form: 'delete-form' }, { text: 'Vazgeç', icon: 'ti ti-x', href: links.show }] }]
  })
  @!component('ui::components/page_header', { title: title + ' silinsin mi?', breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)} }, { label: title, url: links.show }, { label: 'Sil' }] })
  @!component('ui::components/alert', { variant: 'warning', message: 'Kayıt kalıcı olarak silinir; bu işlem geri alınamaz.', layout: 'multiline' })
  <form id="delete-form" method="POST" action="{{ links.destroy }}" data-turbo="false" style="margin-top: 16px">
    {{ csrfField() }}
    @!component('ui::components/kv_list', { items: [${summary.join(', ')}] })
  </form>
@end
`
}

// --- Test -------------------------------------------------------------------------------------

/** Doğrulama için geçerli örnek değer. */
function sample(f: Field): string {
  switch (f.type) {
    case 'code':
      return q('A-01')
    case 'text':
    case 'textarea':
      return q(`Örnek ${lowerFirst(f.label)}`)
    case 'bool':
      return 'true'
    case 'int':
      return '3'
    case 'date':
      return q('2026-01-31')
    default:
      return q('12,5')
  }
}

export function unitTest(c: EntityContext): string {
  const required = c.fields.filter((f) => f.required)
  const code = c.fields.find((f) => f.type === 'code')
  const decimal = c.fields.find((f) => f.type === 'decimal' || f.type === 'money')
  const valid = c.fields.map((f) => `${f.name}: ${sample(f)}`).join(', ')
  return `/** ${c.pluralLabel} girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { read${c.pascal}Input } from '../../application/${c.name}.ts'${c.machine ? `\nimport { ${machineName(c)} } from '../../contracts/index.ts'` : ''}

const VALID = { ${valid} }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = read${c.pascal}Input(r)
  return { value, issues: r.issues }
}

describe(${q(`${c.module.id} · ${c.label} girdisi`)}, () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })
${
  required.length
    ? `
  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining([${required
      .filter((f) => f.type !== 'bool')
      .map((f) => q(f.name))
      .join(', ')}]))
  })
`
    : ''
}${
    code
      ? `
  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, ${code.name}: 'a-01' }).value.${code.name}).toBe('A-01')
    expect(read({ ...VALID, ${code.name}: 'A 01' }).issues.map((i) => i.path)).toContain(${q(code.name)})
  })
`
      : ''
  }${
    decimal
      ? `
  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, ${decimal.name}: '12,5' }).value.${decimal.name}).toBe('12.5')
    expect(read({ ...VALID, ${decimal.name}: 'abc' }).issues.map((i) => i.path)).toContain(${q(decimal.name)})
  })
`
      : ''
  }${
    c.machine
      ? `
  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = ${machineName(c)}.states.map((s) => s.id) as string[]
    expect(${machineName(c)}.initial).toBe(ids[0])
    for (const t of ${machineName(c)}.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
`
      : ''
  }})
`
}
