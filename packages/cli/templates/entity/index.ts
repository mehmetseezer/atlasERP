/**
 * make:entity şablonları (Mimari Kitapçık 9.4, Modül Kitapçığı "Module builder"): bir kayıt türü
 * için migration, sözleşmeler, komut ve sorgu işleyicileri, controller, liste/kayıt/silme ekranları
 * ve birim testi. Kalıp contacts "Cari grupları" ve sales "Kayıp nedenleri" ekranlarıdır.
 */
import { sumDecimals, type TextFormat } from '@atlas/sdk'
import {
  dtoType,
  indexColumn,
  inputFields,
  inputType,
  isNumeric,
  isTextual,
  keyField,
  fieldAction,
  isUser,
  openFields,
  ME,
  outOfRange,
  rangeText,
  resetOf,
  rowType,
  sqlColumn,
  textFormat,
  type Field,
} from '../../src/fields.ts'
import { listedFields, titleOf } from '../../src/design.ts'
import type { LineTotal } from '../../src/lines.ts'
import { lowerFirst, q } from '../../src/naming.ts'
import type { Relation } from '../../src/relations.ts'
import {
  afterSave,
  askedFields,
  askingSteps,
  asksOf,
  checkedRelations,
  commandInput,
  detailType,
  hasAfter,
  hasAsks,
  hasSignals,
  guardedFields,
  hasGuarded,
  hidden,
  mapShown,
  shownName,
  withheldName,
  foreignImports,
  editableStates,
  hasRequired,
  checksOnStep,
  hasChecks,
  hasConditions,
  hasSets,
  ruleHelpers,
  ruleImports,
  setSpread,
  machineName,
  requiredFields,
  numberField,
  parentColumn,
  queryName,
  readOnlyFields,
  relationFields,
  relationName,
  relationTargets,
  relationVar,
  revealCommand,
  secretFields,
  secretsType,
  seedsName,
  selectOptions,
  selectType,
  selects,
  sequenceName,
  teamsArg,
  teamsParam,
  teamsType,
  totalsOf,
  transitionCommand,
  transitionsTable,
  visibleName,
  visibleRows,
  type EntityContext,
} from './context.ts'
import {
  contractTypes,
  customController,
  customFieldsQuery,
  customMember,
  customReader,
  customView,
  featureContracts,
  featureHelpers,
  givenName,
  hasViews,
  linkAdapters,
  linkHint,
  linkMembers,
  linkTypes,
  measureImports,
  measureMembers,
  measureValues,
  moveCommand,
  moveHandler,
  prepareInput,
  readCustom,
  saveCustom,
  signalImport,
  viewsController,
} from './features.ts'
import {
  accessContracts,
  approvalBanner,
  choicesQuery,
  hasActions,
  hasApproval,
  hasLookups,
  hasStep,
  linkedQuery,
  linkedView,
  panelSlotName,
  panelsView,
  stepApplication,
} from './access.ts'

export { sequenceName, type EntityContext } from './context.ts'

const perm = (c: EntityContext, action: string) => `${c.module.id}.${c.name}.${action}`
const msg = (c: EntityContext, verb: string) => `${c.module.id}.${verb}-${c.name}.v1`
const msgs = (c: EntityContext, verb: string) => `${c.module.id}.${verb}-${c.plural}.v1`
/** Onaya giden kayıtta bekleyen talebin kimliği ve son onay sonucunun açıklaması */
export const approvalColumns = (c: EntityContext): string[] =>
  hasApproval(c) ? ['approval_request_id TEXT', "approval_note TEXT NOT NULL DEFAULT ''"] : []
const statusType = (c: EntityContext) => `${c.pascal}Status`

// --- Migration --------------------------------------------------------------------------------

/** `partial`: boş değer birden çok kayıtta olabilir (isteğe bağlı kod, sonradan eklenen kod ve numara). */
const uniqueIndex = (c: EntityContext, f: Field, partial: boolean) =>
  `CREATE UNIQUE INDEX ${c.table}_${f.column}_uq ON ${c.table} (company_id, ${f.column})${partial ? ` WHERE ${f.column} <> ''` : ''};`

/** Birlikte benzersiz alanlar; boş değer kurala girmez (NULL'lar zaten ayrı sayılır). */
const setName = (c: EntityContext, set: readonly Field[]) => `${c.table}_${set.map((f) => f.column).join('_')}_uq`
const setIndex = (c: EntityContext, set: readonly Field[]) => {
  const filled = set.filter(isTextual).map((f) => `${f.column} <> ''`)
  return `CREATE UNIQUE INDEX ${setName(c, set)} ON ${c.table} (company_id, ${set.map((f) => f.column).join(', ')})${filled.length ? ` WHERE ${filled.join(' AND ')}` : ''};`
}
/** Var olan tabloda değişen benzersizlik kuralları. Tekrar eden kayıt varsa güncelleme durur, veri değişmez. */
export const alterUniques = (before: EntityContext, after: EntityContext): string[] => {
  const names = (c: EntityContext) => new Set(c.design.unique.map((set) => setName(c, set)))
  const [old, now] = [names(before), names(after)]
  return [
    ...[...old].filter((name) => !now.has(name)).map((name) => `DROP INDEX ${name};`),
    ...after.design.unique.filter((set) => !old.has(setName(after, set))).map((set) => setIndex(after, set)),
  ]
}

/** Gizli alanın kör indeksi */
const addIndexColumn = (c: EntityContext, f: Field) => (indexColumn(f) ? [`ALTER TABLE ${c.table} ADD COLUMN ${indexColumn(f)} TEXT;`] : [])
const secretIndex = (c: EntityContext, f: Field) =>
  indexColumn(f) ? [`CREATE INDEX ${c.table}_${f.column}_ix ON ${c.table} (company_id, ${indexColumn(f)});`] : []

/** Üretilmiş kayda eklenen kolonlar (updateEntityFrom). */
export function alterMigration(
  c: EntityContext,
  columns: ReadonlyArray<{ readonly field: Field; readonly sql: string }>,
  status: boolean,
  /** Satır tablosu ve toplam kolonları (lines.ts) */
  more: readonly string[] = [],
  /** Metinden gizliye çevrilen alanlar */
  sealed: readonly Field[] = []
): string {
  const add = (sql: string) => `ALTER TABLE ${c.table} ADD COLUMN ${sql};`
  return `-- ${c.module.id} · ${c.pluralLabel}: yeni alanlar (üreten: atlas make:entity --update)
${[
  ...columns.map((x) => add(x.sql)),
  ...[...columns.map((x) => x.field), ...sealed].flatMap((f) => addIndexColumn(c, f)),
  ...(status ? [add(`status TEXT NOT NULL DEFAULT '${c.machine!.initial}'`)] : []),
  ...columns.flatMap(({ field: f }) =>
    f.type === 'code' || f.type === 'number'
      ? [uniqueIndex(c, f, true)]
      : f.type === 'relation'
        ? [`CREATE INDEX ${c.table}_${f.column}_ix ON ${c.table} (company_id, ${f.column});`]
        : []
  ),
  ...[...columns.map((x) => x.field), ...sealed].flatMap((f) => secretIndex(c, f)),
  ...(status ? [`CREATE INDEX ${c.table}_status_ix ON ${c.table} (company_id, status);`] : []),
  ...more,
].join('\n')}
`
}

export function migration(c: EntityContext): string {
  const cols = [
    'id TEXT PRIMARY KEY',
    'company_id TEXT NOT NULL',
    ...c.fields.flatMap((f) => {
      const table = c.relations[f.name]?.table
      return [table ? `${sqlColumn(f)} REFERENCES ${table} (id)` : sqlColumn(f), ...(indexColumn(f) ? [`${indexColumn(f)} TEXT`] : [])]
    }),
    ...(c.machine ? [`status TEXT NOT NULL DEFAULT '${c.machine.initial}'`] : []),
    ...approvalColumns(c),
    ...totalsOf(c).map((t) => `${t.column} TEXT`),
    'version INTEGER NOT NULL DEFAULT 1',
    'created_at TEXT NOT NULL',
    'updated_at TEXT NOT NULL',
  ]
  const code = c.fields.find((f) => f.type === 'code')
  const unique = [code, numberField(c)].flatMap((f) => f ?? [])
  const index = unique.length
    ? unique.map((f) => uniqueIndex(c, f, !f.required)).join('\n')
    : `CREATE INDEX ${c.table}_company_ix ON ${c.table} (company_id);`
  return `-- ${c.module.id} · ${c.pluralLabel} (üreten: atlas make:entity)
CREATE TABLE ${c.table} (
${cols.map((l) => `  ${l}`).join(',\n')}
);
${index}${c.machine ? `\nCREATE INDEX ${c.table}_status_ix ON ${c.table} (company_id, status);` : ''}${relationFields(c)
    .map((f) => `\nCREATE INDEX ${c.table}_${f.column}_ix ON ${c.table} (company_id, ${f.column});`)
    .join('')}${secretFields(c).flatMap((f) => secretIndex(c, f)).map((l) => `\n${l}`).join('')}${c.design.unique.map((set) => `\n${setIndex(c, set)}`).join('')}
`
}

// --- Sözleşmeler ------------------------------------------------------------------------------

export function contracts(c: EntityContext): string {
  const dto = c.fields.map((f) => `${f.type === 'secret' ? '  /** Maskeli; açık değeri ' + revealCommand(c) + ' verir */\n' : ''}  readonly ${f.name}: ${dtoType(f, selectType(c, f))}`).join('\n')
  const input = inputFields(c.fields)
    .map((f) => `${f.type === 'secret' ? '  /** Güncellemede maskeli değer verilirse kayıttaki korunur */\n' : ''}  readonly ${f.name}${f.required ? '' : '?'}: ${inputType(f, selectType(c, f))}`)
    .join('\n')
  const m = c.machine
  const machine = m
    ? `
export type ${statusType(c)} = ${m.states.map((st) => q(st.id)).join(' | ')}

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ${machineName(c)} = {
  initial: ${q(m.initial)},${editableStates(c).length ? `\n  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */\n  editable: [${[m.initial, ...editableStates(c)].map(q).join(', ')}],` : ''}
  states: [
${m.states.map((st) => `    { id: ${q(st.id)}, label: ${q(st.label)}${st.tone ? `, tone: ${q(st.tone)}` : ''}${st.aside ? ', aside: true' : ''} },`).join('\n')}
  ],
  transitions: [
${m.transitions.map((t) => `    { id: ${q(t.id)}, label: ${q(t.label)}, from: [${t.from.map(q).join(', ')}], to: ${q(t.to)}, group: ${q(t.group ?? 'Süreç')}${c.lines ? `, requireLines: ${t.requireLines === true}` : ''} },`).join('\n')}
  ],
} as const satisfies {
  initial: ${statusType(c)}${editableStates(c).length ? `\n  editable: readonly ${statusType(c)}[]` : ''}
  states: ReadonlyArray<{ id: ${statusType(c)}; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ${statusType(c)}[]; to: ${statusType(c)}; group: string${c.lines ? '; requireLines: boolean' : ''} }>
}
${m.transitions
  .map(
    (t) => `
/** İzin: ${perm(c, t.id)}. ${t.label}: ${t.from.join(' | ')} → ${t.to} */
export const ${transitionCommand(c, t.id)} = defineCommand<{ readonly id: string; readonly version: number${asksOf(c, t.id)
      .map((f) => `; readonly ${f.name}${f.required ? '' : '?'}: ${inputType(f, selectType(c, f))}`)
      .join('')} }, ${detailType(c)}>(
  ${q(`${c.module.id}.${t.id}-${c.name}.v1`)}
)`
  )
  .join('\n')}
`
    : ''
  const options = selects(c)
    .map(
      (f) => `/** ${f.label} seçenekleri */
export const ${selectOptions(c, f)} = [
${f.options!.map((o) => `  { value: ${q(o.value)}, label: ${q(o.label)} },`).join('\n')}
] as const
export type ${selectType(c, f)} = (typeof ${selectOptions(c, f)})[number]['value']

`
    )
    .join('')
  const secrets = secretFields(c)
  const reveal = secrets.length
    ? `/** Gizli alanların açık değerleri */
export interface ${secretsType(c)} {
${secrets.map((f) => `  readonly ${f.name}: string`).join('\n')}
}
/** İzin: ${perm(c, 'reveal')}. Komuttur: her görüntüleme aynı işlemde denetim kaydına yazılır. */
export const ${revealCommand(c)} = defineCommand<{ readonly id: string }, ${secretsType(c)}>(${q(msg(c, 'reveal'))})
`
    : ''
  const seeds = c.seeds?.length
    ? `
/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const ${seedsName(c)}: readonly ${c.pascal}Input[] = [
${c.seeds
  .map(
    (seed) =>
      `  { ${inputFields(c.fields)
        .flatMap((f) => (seed[f.name] === undefined ? [] : [`${f.name}: ${literal(f, seed[f.name]!)}`]))
        .join(', ')} },`
  )
  .join('\n')}
]
/** İzin: ${perm(c, 'create')}. Kodu kayıtlı olanlara dokunmaz. */
export const Load${seedsName(c)} = defineCommand<Record<string, never>, { readonly added: number }>(${q(msgs(c, 'load-default'))})
`
    : ''
  return `/** ${c.pluralLabel} sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, ${c.access.panelSlot ? 'definePanelSlot, ' : ''}defineQuery${c.machine ? ', type StateTone' : ''}${[...contractTypes(c), ...(paged(c) ? ['type PageRequest', 'type PageResult'] : [])].map((t) => `, ${t}`).join('')} } from '@atlas/sdk'
${c.lines ? `import type { ${c.lines.entity.pascal}Dto, ${c.lines.entity.pascal}Input } from './${c.lines.entity.name}.ts'\n` : ''}
${options}export interface ${c.pascal}Dto {
  readonly id: string
${dto}${m ? `\n  readonly status: ${statusType(c)}` : ''}${
    hasApproval(c)
      ? '\n  /** Bekleyen onay talebi (base) */\n  readonly approvalRequestId: string | null\n  /** Son onay reddedildiyse ya da geri çekildiyse nedeni */\n  readonly approvalNote: string'
      : ''
  }${totalsOf(c)
    .map((t) => `\n  /** ${t.label} */\n  readonly ${t.name}: string`)
    .join('')}${measureMembers(c)}${hasGuarded(c) ? '\n  /** Görme izni olmadığı için boş dönen alanlar */\n  readonly withheld: readonly string[]' : ''}
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ${c.pascal}Input {
${input}${customMember(c)}
}
${
    c.lines
      ? `
/** Satırlarıyla birlikte kayıt */
export interface ${detailType(c)} extends ${c.pascal}Dto {
  readonly lines: readonly ${c.lines.entity.pascal}Dto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface ${commandInput(c)} extends ${c.pascal}Input {
  readonly lines: readonly ${c.lines.entity.pascal}Input[]
}
`
      : ''
  }
/** İzin: ${perm(c, 'read')} */
export const List${c.pluralPascal} = defineQuery<Record<string, never>, ${c.pascal}Dto[]>(${q(msgs(c, 'list'))})
${paged(c) ? `/** İzin: ${perm(c, 'read')}. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const Page${c.pluralPascal} = defineQuery<{ readonly grid: PageRequest }, PageResult<${c.pascal}Dto>>(${q(msgs(c, 'page'))})
` : ''}/** İzin: ${perm(c, 'read')} */
export const Get${c.pascal} = defineQuery<{ readonly id: string }, ${detailType(c)}>(${q(msg(c, 'get'))})
/** İzin: ${perm(c, 'create')} */
export const Create${c.pascal} = defineCommand<${commandInput(c)}, ${detailType(c)}>(${q(msg(c, 'create'))})
/** İzin: ${perm(c, 'update')}. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const Update${c.pascal} = defineCommand<
  ${commandInput(c)} & { readonly id: string; readonly version: number },
  ${detailType(c)}
>(${q(msg(c, 'update'))})
/** İzin: ${perm(c, 'delete')} */
export const Delete${c.pascal} = defineCommand<{ readonly id: string }, void>(${q(msg(c, 'delete'))})
${reveal}${seeds}${machine}${accessContracts(c)}${featureContracts(c)}`
}

/** Denetlenmiş metin değerin TS karşılığı. */
export const literal = (f: Field, value: string): string => (f.type === 'bool' || f.type === 'int' ? value : q(value))

// --- Uygulama katmanı -------------------------------------------------------------------------

export function readLine(f: Field): string {
  const req = f.required ? 'required: true, ' : ''
  switch (f.type) {
    case 'code':
      return `const ${f.name} = (r.text(${q(f.name)}, { ${req}max: 30 }) ?? '').toUpperCase()
  if (${f.name} && !CODE.test(${f.name})) r.issues.push({ path: ${q(f.name)}, message: 'büyük harf, rakam, - ve _' })`
    case 'text':
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}max: 200${textFormat(f) ? `, pattern: TEXT_FORMATS.${f.format}.pattern, patternMessage: TEXT_FORMATS.${f.format}.message` : ''} }) ?? ''`
    case 'secret':
      return `const ${f.name} = readSecret(r, ${q(f.name)}, { ${req}format: ${q(f.format!)} })`
    case 'textarea':
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}max: 2000 }) ?? ''`
    case 'bool':
      return `const ${f.name} = r.bool(${q(f.name)}) ?? ${f.default === 'true'}`
    case 'int':
      return `const ${f.name} = r.int(${q(f.name)}, { ${req}min: ${f.min ?? 0}${f.max === undefined ? '' : `, max: ${f.max}`} })`
    case 'date':
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined`
    case 'select':
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}pattern: /^(${f.options!.map((o) => o.value).join('|')})$/, patternMessage: 'listeden bir değer seçin' }) || undefined`
    case 'relation':
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined`
    default:
      return `const ${f.name} = r.text(${q(f.name)}, { ${req}max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined${
        f.min === undefined && f.max === undefined
          ? ''
          : `\n  r.range(${q(f.name)}, ${f.name}, { ${[...(f.min === undefined ? [] : [`min: ${q(f.min)}`]), ...(f.max === undefined ? [] : [`max: ${q(f.max)}`])].join(', ')} })`
      }`
  }
}

/** Koşullu alanlar: hangileri görünüyor ve görünen zorunlu alan dolu mu */
function shownLines(fields: readonly Field[]): string {
  const conditional = fields.filter((f) => f.showWhen)
  if (!conditional.length) return ''
  const test = ({ field, values }: NonNullable<Field['showWhen']>) =>
    fields.find((f) => f.name === field)!.type === 'bool'
      ? `[${values.join(', ')}].includes(${field})`
      : `[${values.map(q).join(', ')}].includes(${field} ?? '')`
  return `
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
${conditional.map((f) => `    ${f.name}: ${test(f.showWhen!)},`).join('\n')}
  }${conditional
    .filter((f) => f.showWhen!.required)
    .map((f) => `\n  if (shown.${f.name} && ${f.type === 'int' ? `${f.name} === undefined` : `!${f.name}`}) r.issues.push({ path: ${q(f.name)}, message: 'zorunlu' })`)
    .join('')}`
}

/** Girdi nesnesindeki değer: zorunlu olmayan sayı ve tarihler verilmemişse yazılmaz. */
export function inputEntry(f: Field, type = inputType(f)): string {
  if (f.showWhen && isTextual(f)) return `${f.name}: shown.${f.name} ? ${f.name} : ''`
  if (f.showWhen && f.type === 'bool') return `${f.name}: shown.${f.name} && ${f.name}`
  if (isTextual(f) || f.type === 'bool') return `${f.name}`
  if (f.required) return `${f.name}: ${f.name} as ${type}`
  const given = `${f.showWhen ? `shown.${f.name} && ` : ''}${f.name} !== undefined`
  if (f.type === 'select') return `...(${given} ? { ${f.name}: ${f.name} as ${type} } : {})`
  return `...(${given} ? { ${f.name} } : {})`
}

export function columnValue(f: Field): string {
  if (f.type === 'secret') return `keepSecret(${q(f.name)}, ${q(f.format!)}, input.${f.name}${f.required ? '' : " ?? ''"}, before?.${f.column})`
  if (isTextual(f)) return `input.${f.name}${f.required ? '' : " ?? ''"}`
  if (f.type === 'bool') return `input.${f.name} ? 1 : 0`
  return f.required ? `input.${f.name}` : `input.${f.name} ?? null`
}

/** Salt okunur alanın yeni kayıttaki değeri: varsayılanı, yoksa boş */
function systemValue(f: Field): string {
  if (f.type === 'bool') return f.default === 'true' ? '1' : '0'
  if (f.default !== undefined) return f.type === 'int' ? f.default : q(f.default)
  return isTextual(f) ? "''" : 'null'
}

/** application: düğmelerin sorduğu bilgilerin okunması. Verilmeyen isteğe bağlı bilgi kaydı değiştirmez. */
function askedReaders(c: EntityContext): string {
  if (!hasAsks(c)) return ''
  const value = (f: Field) => {
    if (f.type === 'bool') return `${f.name} ? 1 : 0`
    if (f.type === 'code' || f.type === 'text' || f.type === 'textarea') return f.name
    return f.required ? `${f.name} as ${f.type === 'int' ? 'number' : 'string'}` : `${f.name} ?? null`
  }
  return `/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof ${machineName(c)}.transitions)[number]['id'], (r: InputReader) => Partial<${c.pascal}Row>>> = {
${askingSteps(c)
  .map((t) => {
    const fields = asksOf(c, t.id)
    return `  ${q(t.id)}: (r) => {
    ${fields.map(readLine).join('\n').replace(/\n +/g, '\n    ')}
    return {
${fields.map((f) => (f.required ? `      ${f.column}: ${value(f)},` : `      ...(r.has(${q(f.name)}) ? { ${f.column}: ${value(f)} } : {}),`)).join('\n')}
    }
  },`
  })
  .join('\n')}
}
/** Durum geçişi girdisi; \`asked\` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<${c.pascal}Row>
}

`
}

function dtoValue(c: EntityContext, f: Field): string {
  if (f.type === 'select') return `r.${f.column} as ${dtoType(f, selectType(c, f))}`
  if (f.type === 'secret') return `maskSecret(r.${f.column}, ${q(f.format!)})`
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

/** Kullanıcının kendini seçebildiği alan: kaydın sahibi ya da varsayılanı oturumdaki kullanıcı olan bağlantı */
const ownFieldOf = (c: EntityContext) => (f: Field) => isUser(f) && (f === c.features.owner || f.default === ME)

export function application(c: EntityContext): string {
  const code = c.fields.find((f) => f.type === 'code')
  const key = keyField(c.fields)
  const helpers = inputHelpers([...inputFields(c.fields), ...askedFields(c)])
  const formats = [...inputFields(c.fields), ...askedFields(c)].some(textFormat)
  const rowFields = c.fields.map((f) => `  ${f.column}: ${rowType(f)}`).join('\n')
  const columns = inputFields(c.fields)
    .map((f) => `    ${f.column}: ${columnValue(f)},`)
    .join('\n')
  const unique = code
    ? `
/** ${code.label} şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<${c.pascal}Row>, value: string, selfId?: string) {${code.required ? '' : '\n  if (!value) return'}
  const clash = await table.findOne({ ${code.column}: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError('Geçersiz girdi', [{ path: ${q(code.name)}, message: 'bu kod kullanılıyor' }])
}
`
    : ''
  const sets = c.design.unique
  const uniqueSets = sets.length
    ? `
/** Birlikte benzersiz alanlar; biri boşsa kayıt kurala girmez. Eşzamanlı kaydı tablodaki benzersiz indeks durdurur. */
async function assertUniqueSets(table: ScopedTable<${c.pascal}Row>, input: ${c.pascal}Input, selfId?: string) {
  const sets: ReadonlyArray<{ where: Partial<${c.pascal}Row>; paths: readonly string[]; message: string }> = [
${sets
  .map((set) => {
    const message = set.length > 1 ? `aynı ${set.map((f) => f.label).join(' + ')} ile kayıt var` : 'bu değerle kayıt var'
    return `    { where: { ${set.map((f) => `${f.column}: ${columnValue(f)}`).join(', ')} }, paths: [${set.map((f) => q(f.name)).join(', ')}], message: ${q(message)} },`
  })
  .join('\n')}
  ]
  for (const { where, paths, message } of sets) {
    if (Object.values(where).some((v) => v === null || v === '')) continue
    const clash = await table.findOne(where)
    if (clash && clash.id !== selfId) throw new ValidationError('Geçersiz girdi', paths.map((path) => ({ path, message })))
  }
}
`
    : ''
  const number = numberField(c)
  const secrets = secretFields(c)
  const secretImports = secrets.length
    ? ['keepSecret', 'maskSecret', ...(paged(c) && searchable(c).some((f) => f.type === 'secret') ? ['normalizeSecret'] : []), 'readSecret', ...(c.features.timeline ? ['secretChanges'] : [])]
    : []
  const { sort } = c.design
  const order = sort ? `[[${q(sort.column)}, '${sort.desc ? 'desc' : 'asc'}']]` : number ? `[['created_at', 'desc']]` : key ? `[[${q(key.column)}, 'asc']]` : `[['created_at', 'desc']]`
  const m = c.machine
  const refs = checkedRelations(c)
  const inputRefs = refs.filter((f) => !f.readOnly)
  const asks = hasAsks(c)
  const askedRefs = askedFields(c).filter((f) => f.type === 'relation')
  const system = (indent: string) => readOnlyFields(c).map((f) => `\n${indent}${f.column}: ${systemValue(f)},`).join('')
  const L = c.lines?.entity
  const lineRefs = !!L && relationFields(L).length > 0
  const totals = totalsOf(c)
  const step = hasStep(c)
  const actions = hasActions(c)
  const approvalRow = hasApproval(c) ? { approval_request_id: 'null', approval_note: "''" } : {}
  const approvalValues = (indent: string) =>
    Object.entries(approvalRow)
      .map(([k, v]) => `\n${indent}${k}: ${v},`)
      .join('')
  // Durumsuz belge kaydedilince kesindir; tamlık denetimi kayıtta, durumlu belgede geçişte yapılır.
  const checkOnSave = !!L && !m
  const handlerParams = `table: ScopedTable<${c.pascal}Row>${L ? `, lines: ScopedTable<${L.pascal}Row>` : ''}`
  const guarded = hasGuarded(c)
  const needsValidation = !!code || sets.length > 0 || !!m || refs.length > 0 || checkOnSave || c.features.customFields || guarded || hasChecks(c)
  const given = givenName(c)
  const mine = refs.filter(ownFieldOf(c))
  // Düğmenin sorduğu bağlantı da aynı denetimden geçer.
  const refsInput = askedRefs.length ? `Partial<Record<${refs.map((f) => q(f.name)).join(' | ')}, string | null>>` : `${c.pascal}Input`
  const machineImports = m
    ? [...m.transitions.map((t) => transitionCommand(c, t.id)), machineName(c), `type ${statusType(c)}`]
    : []
  const contractImports = [
    `Create${c.pascal}`,
    `Delete${c.pascal}`,
    `Get${c.pascal}`,
    `List${c.pluralPascal}`,
    ...(paged(c) ? [`Page${c.pluralPascal}`] : []),
    ...(secrets.length ? [revealCommand(c), `type ${secretsType(c)}`] : []),
    `Update${c.pascal}`,
    ...machineImports,
    ...selects(c).map((f) => `type ${selectType(c, f)}`),
    ...(c.features.board?.link ? [moveCommand(c)] : []),
    ...(c.seeds?.length ? [seedsName(c), `Load${seedsName(c)}`] : []),
    `type ${c.pascal}Dto`,
    ...(L ? [`type ${detailType(c)}`, `type ${commandInput(c)}`] : []),
    `type ${c.pascal}Input`,
  ]
  const lineImports = L
    ? `import { ${[...(totals.length ? [`${c.camel}Totals`] : []), `${c.camel}Problems`].join(', ')} } from '../domain/${c.name}.ts'
import {
  ${[
    ...(lineRefs ? [`assert${L.pascal}Refs`] : []),
    `find${L.pluralPascal}`,
    `read${L.pluralPascal}`,
    `save${L.pluralPascal}`,
    ...(totals.length ? [`with${c.pascal}Totals`] : []),
    ...(lineRefs ? [`type ${L.pascal}Refs`] : []),
    `type ${L.pascal}Row`,
  ].join(',\n  ')},
} from './${L.name}.ts'
`
    : ''
  const patchTotals = totals.length
    ? `\n/** Belge toplamları; hesap kuralı domain/${c.name}.ts içindedir. */
const totalColumns = (input: ${commandInput(c)}) => {
  const totals = ${c.camel}Totals(input.lines)
  return { ${totals.map((t) => `${t.column}: totals.${t.name}`).join(', ')} }
}
`
    : ''
  const lineHelpers = L
    ? `
/** Kayıt ve satırları */
async function detail(lines: ScopedTable<${L.pascal}Row>, row: ${c.pascal}Row): Promise<${detailType(c)}> {
  ${totals.length ? `const [filled = row] = await with${c.pascal}Totals(lines, [row])\n  ` : ''}return { ...to${c.pascal}(${totals.length ? 'filled' : 'row'}), lines: await find${L.pluralPascal}(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/${c.name}.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof ${c.camel}Problems>[0]) {
  const problems = ${c.camel}Problems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}
${patchTotals}`
    : ''
  const read = (what: string) =>
    readCustom(c, L ? `{ ...${what}(r), lines: read${L.pluralPascal}(input, r) }` : `${what}(r)`)
  const assertLines = (before: string) =>
    (lineRefs
      ? `\n      await assert${L!.pascal}Refs(lineRefs, input.lines${before})`
      : '') + (checkOnSave ? '\n      assertComplete(input.lines)' : '')
  const refHelpers = refs.length
    ? `
${linkTypes(c)}/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/${c.name}-refs.ts). */
export interface ${c.pascal}Refs {
${refs.map((f) => `  ${f.name}(id: string): Promise<unknown>`).join('\n')}${linkMembers(c)}
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir.${mine.length ? ' Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir.' : ''} */
async function assertRefs(refs: ${c.pascal}Refs, input: ${refsInput}, before?: ${c.pascal}Row${mine.length ? ', me?: string | null' : ''}) {
  const links = [
${refs.map((f) => `    { path: ${q(f.name)}, value: input.${f.name}, old: before?.${f.column}, find: ${mine.includes(f) ? `(id: string) => (id === me ? Promise.resolve(true) : refs.${f.name}(id))` : `refs.${f.name}`} },`).join('\n')}
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: 'kayıt bulunamadı' })
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}
`
    : ''
  // Kendine bağlantı: kayıt kendisinin üst kaydı olamaz (daha uzun döngüler iş kuralıdır).
  const selfRefs = inputRefs.filter((f) => c.relations[f.name]!.key === c.name)
  const selfCheck = selfRefs
    .map(
      (f) =>
        `\n      if (input.${f.name} === before.id)\n        throw new ValidationError('Geçersiz girdi', [{ path: ${q(f.name)}, message: 'kayıt kendisine bağlanamaz' }])`
    )
    .join('')
  const result = (row: string) => {
    const full = L ? `detail(lines, ${row})` : `to${c.pascal}(${row})`
    return guarded ? `(await ${shownName(c)}(ctx))(${L ? 'await ' : ''}${full})` : full
  }
  const stepInput = asks ? 'StepInput' : '{ id: string; version: number }'
  const now = asks ? 'current' : 'before'
  const machineHelpers = m
    ? `
const statusLabel = (id: string) => ${machineName(c)}.states.find((st) => st.id === id)?.label ?? id

${
        editableStates(c).length
          ? `function assertEditable(row: ${c.pascal}Row) {
  if (!(${machineName(c)}.editable as readonly string[]).includes(row.status))
    throw new ValidationError(\`"\${statusLabel(row.status)}" durumundaki kayıt değiştirilemez.\`, [])
}`
          : `/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: ${c.pascal}Row) {
  if (row.status !== ${machineName(c)}.initial)
    throw new ValidationError(
      \`Yalnızca "\${statusLabel(${machineName(c)}.initial)}" durumundaki kayıt değiştirilebilir (şu an: \${statusLabel(row.status)}).\`,
      []
    )
}`
      }

${editableStates(c).length ? `/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: ${c.pascal}Row) {
  if (row.status !== ${machineName(c)}.initial)
    throw new ValidationError(\`Yalnızca "\${statusLabel(${machineName(c)}.initial)}" durumundaki kayıt silinebilir (şu an: \${statusLabel(row.status)}).\`, [])
}

` : ''}${requiredFields(c)}${askedReaders(c)}${step ? `${stepApplication(c).trimStart()}\n` : ''}/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<${c.pascal}Row>,${L ? `\n  lines: ScopedTable<${L.pascal}Row>,` : ''}${actions ? `\n  actions: ${c.pascal}Actions,` : ''}${askedRefs.length ? `\n  refs: ${c.pascal}Refs,` : ''}
  command: CommandHandlerRegistration<${stepInput}, ${detailType(c)}>['command'],
  id: (typeof ${machineName(c)}.transitions)[number]['id']${c.features.team ? `,\n  teams: ${teamsType(c)}` : ''}
): CommandHandlerRegistration<${stepInput}, ${detailType(c)}> {
  const step = ${machineName(c)}.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: \`${c.module.id}.${c.name}.\${id}\` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0${asks ? '\n      const asked = ASKED[id]?.(r)' : ''}
      r.done()
      return { id: recordId, version${asks ? ', ...(asked ? { asked } : {})' : ''} }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before${hidden(c, 'before')}) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(\`"\${step.label}" bu durumda yapılamaz (şu an: \${statusLabel(before.status)}).\`, [])${
        askedRefs.length
          ? `\n      await assertRefs(refs, { ${askedRefs.map((f) => `${f.name}: input.asked?.${f.column} ?? null`).join(', ')} }, before${mine.length ? ', ctx.principal?.userId' : ''})`
          : ''
      }${
        step
          ? `
      const after = await apply${c.pascal}Step({ table${L ? ', lines' : ''}${actions ? ', actions' : ''} }, ctx, before, id, { version: input.version${asks ? ', ...(input.asked ? { values: input.asked } : {})' : ''} })
      ${c.features.timeline ? `ctx.audit.resource(RESOURCE, before.id, ${c.camel}Changes(before, after))` : 'ctx.audit.resource(RESOURCE, before.id)'}
      return ${result('after')}`
          : `${asks && (hasRequired(c) || hasConditions(c) || setSpread(c, 'x').includes(', x')) ? '\n      const current = { ...before, ...input.asked }' : ''}${hasRequired(c) ? `\n      assertFilled(${now}, id)` : ''}${hasConditions(c) ? `\n      assertReady(${now}, id, ctx)` : ''}${L ? `\n      if (step.requireLines) assertComplete(await find${L.pluralPascal}(lines, before.id))` : ''}
      const patch = { ${asks ? '...input.asked, ' : ''}${setSpread(c, now)}status: step.to, updated_at: ctx.now().toISOString() }${checksOnStep(c) ? '\n      assertChecks({ ...before, ...patch }, ctx)' : ''}
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)${
        hasAfter(c)
          ? `
      const after: ${c.pascal}Row = { ...before, ...patch, version }${afterSave(c, 'id', 'after', 'before', '      ')}
      return ${result('after')}`
          : `
      ctx.audit.resource(RESOURCE, before.id)
      return ${result('{ ...before, ...patch, version }')}`
      }`
      }
    },
  }
}
`
    : ''
  return `/**
 * ${c.pluralLabel}: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ${needsValidation ? 'ConflictError, NotFoundError, ValidationError' : 'ConflictError, NotFoundError'} } from '@atlas/kernel'
import {${c.features.timeline ? '\n  auditDiff,' : ''}
  ID,
  InputReader,${c.features.owner ? '\n  matchesAny,' : ''}${measureImports(c).filter((n) => n !== 'subtractDecimals').map((n) => `\n  ${n},`).join('')}${paged(c) && c.machine ? '\n  openStates,' : ''}${paged(c) ? '\n  pageInput,\n  tablePage,' : ''}${secretImports.map((n) => `\n  ${n},`).join('')}${measureImports(c).includes('subtractDecimals') ? '\n  subtractDecimals,' : ''}${formats ? '\n  TEXT_FORMATS,' : ''}${ruleImports(c).map((n) => `\n  ${n},`).join('')}
  type CommandHandlerRegistration,${step || c.features.owner || guarded || hasChecks(c) || hasConditions(c) || hasSets(c) ? '\n  type HandlerContext,' : ''}${paged(c) ? '\n  type PageRequest,\n  type PageResult,' : ''}
  type QueryHandlerRegistration,
  type ScopedTable,${c.features.owner ? '\n  type TableFilter,' : ''}
} from '@atlas/sdk'
import {
  ${contractImports.join(',\n  ')},
} from '../contracts/index.ts'
${lineImports}${signalImport(c)}
export type ${c.pascal}Row = {
  id: string
  company_id: string
${rowFields}${m ? '\n  status: string' : ''}${hasApproval(c) ? '\n  approval_request_id: string | null\n  approval_note: string' : ''}${totals.map((t) => `\n  ${t.column}: string | null`).join('')}
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: ${q(perm(c, 'read'))} } as const
const CREATE = { permission: ${q(perm(c, 'create'))} } as const
const UPDATE = { permission: ${q(perm(c, 'update'))} } as const
const DELETE = { permission: ${q(perm(c, 'delete'))} } as const
const RESOURCE = ${q(`${c.module.id}.${c.name}`)}${
    number
      ? `
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ${sequenceName(c)} = {
  code: RESOURCE,
  pattern: ${q(number.pattern!)},
  reset: ${q(resetOf(number.pattern!))},
  label: ${q(c.label)},
} as const`
      : ''
  }
${helpers.join('\n')}

export function to${c.pascal}(r: ${c.pascal}Row): ${c.pascal}Dto {
  return {
    id: r.id,
${c.fields.map((f) => `    ${f.name}: ${dtoValue(c, f)},`).join('\n')}${m ? `\n    status: r.status as ${statusType(c)},` : ''}${hasApproval(c) ? '\n    approvalRequestId: r.approval_request_id,\n    approvalNote: r.approval_note,' : ''}${totals.map((t) => `\n    ${t.name}: r.${t.column} ?? '0',`).join('')}${measureValues(c)}${hasGuarded(c) ? '\n    withheld: [],' : ''}
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar \`r.issues\` içinde toplanır. */
export function read${c.pascal}Input(r: InputReader): ${c.pascal}Input {
  ${inputFields(c.fields).map(readLine).join('\n  ')}${shownLines(inputFields(c.fields))}
  return {
    ${inputFields(c.fields)
      .map((f) => inputEntry(f, inputType(f, selectType(c, f))))
      .join(',\n    ')},
  }
}

${secrets.length ? '/** Maskeli gelen gizli alanda kayıttaki değer korunur. */\n' : ''}const columnsOf = (input: ${c.pascal}Input${secrets.length ? `, before?: ${c.pascal}Row` : ''}) => ({
${columns}
})
${customReader(c)}${unique}${uniqueSets}${refHelpers}${featureHelpers(c)}${lineHelpers}${ruleHelpers(c)}${machineHelpers}
export function ${c.camel}QueryHandlers(${handlerParams}${teamsParam(c)}) {
  const list: QueryHandlerRegistration<Record<string, never>, ${c.pascal}Dto[]> = {
    query: List${c.pluralPascal},
    access: READ,
    async handle(${c.features.owner || guarded ? '_input, ctx' : ''}) {
      return (await ${totals.length ? `with${c.pascal}Totals(lines, ${visibleRows(c, `await table.find({}, { orderBy: ${order} })`)})` : c.features.owner ? `table.find({}, { orderBy: ${order} })).filter(await ${visibleName(c)}(ctx${teamsArg(c)})` : `table.find({}, { orderBy: ${order} })`}).map(to${c.pascal})${mapShown(c)}
    },
  }
${pageHandler(c, order)}  const get: QueryHandlerRegistration<{ id: string }, ${detailType(c)}> = {
    query: Get${c.pascal},
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input${c.features.owner || guarded ? ', ctx' : ''}) {
      const row = await table.findOne({ id: input.id })
      if (!row${hidden(c, 'row')}) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})
      return ${result('row')}
    },
  }
  return [list${paged(c) ? ', page' : ''}, get]
}

export function ${c.camel}CommandHandlers(${handlerParams}${refs.length ? `, refs: ${c.pascal}Refs` : ''}${lineRefs ? `, lineRefs: ${L!.pascal}Refs` : ''}${actions ? `, actions: ${c.pascal}Actions` : ''}${teamsParam(c)}) {
  const create: CommandHandlerRegistration<${commandInput(c)}, ${detailType(c)}> = {
    command: Create${c.pascal},
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = ${read(`read${c.pascal}Input`)}
      r.done()
      return value
    },
    async handle(${given}, ctx) {${prepareInput(c)}${code ? `\n      await assertUnique(table, input.${code.name}${code.required ? '' : " ?? ''"})` : ''}${sets.length ? '\n      await assertUniqueSets(table, input)' : ''}${inputRefs.length ? '\n      await assertRefs(refs, input' + (mine.length ? ', undefined, ctx.principal?.userId' : '') + ')' : ''}${assertLines('')}
      const now = ctx.now().toISOString()
      const row: ${c.pascal}Row = {
        id: ctx.newId(),
        company_id: ctx.companyId!,${number ? `\n        ${number.column}: await ctx.sequences.next(${sequenceName(c)}.code),` : ''}
        ...columnsOf(input),${system('        ')}${m ? `\n        status: ${machineName(c)}.initial,` : ''}${approvalValues('        ')}${totals.length ? '\n        ...totalColumns(input),' : ''}
        version: 1,
        created_at: now,
        updated_at: now,
      }
${hasChecks(c) ? '      assertChecks(row, ctx)\n' : ''}      await table.insert(row)${L ? `\n      await save${L.pluralPascal}(lines, ctx, row.id, input.lines)` : ''}${saveCustom(c, 'row.id')}${hasSignals(c) ? afterSave(c, "'create'", 'row', undefined, '      ') : '\n      ctx.audit.resource(RESOURCE, row.id)'}
      return ${result('row')}
    },
  }

  const update: CommandHandlerRegistration<${commandInput(c)} & { id: string; version: number }, ${detailType(c)}> = {
    command: Update${c.pascal},
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = ${read(`read${c.pascal}Input`)}
      r.done()
      return { ...value, id, version }
    },
    async handle(${given}, ctx) {
      const before = await table.lockForUpdate({ id: ${given}.id })
      if (!before${hidden(c, 'before')}) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})${m ? '\n      assertEditable(before)' : ''}${prepareInput(c, ', before')}${code ? `\n      await assertUnique(table, input.${code.name}${code.required ? '' : " ?? ''"}, before.id)` : ''}${sets.length ? '\n      await assertUniqueSets(table, input, before.id)' : ''}${selfCheck}${inputRefs.length ? '\n      await assertRefs(refs, input, before' + (mine.length ? ', ctx.principal?.userId' : '') + ')' : ''}${assertLines(', await lines.find({ ' + parentColumn(c) + ': before.id })')}
      const patch = { ...columnsOf(input${secrets.length ? ', before' : ''}),${totals.length ? ' ...totalColumns(input),' : ''} updated_at: ctx.now().toISOString() }${hasChecks(c) ? '\n      assertChecks({ ...before, ...patch }, ctx)' : ''}
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)${L ? `\n      await save${L.pluralPascal}(lines, ctx, before.id, input.lines)` : ''}${saveCustom(c, 'before.id')}${
        hasAfter(c)
          ? `
      const after: ${c.pascal}Row = { ...before, ...patch, version }${afterSave(c, "'update'", 'after', 'before', '      ')}
      return ${result('after')}`
          : `
      ctx.audit.resource(RESOURCE, before.id)
      return ${result('{ ...before, ...patch, version }')}`
      }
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
      if (!row${hidden(c, 'row')}) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})${m ? `\n      ${editableStates(c).length ? 'assertDeletable' : 'assertEditable'}(row)` : ''}
      try {${L ? `\n        await lines.delete({ ${parentColumn(c)}: row.id })` : ''}
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }${c.features.customFields ? '\n      await ctx.customFields.remove(RESOURCE, row.id)' : ''}
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

${
  secrets.length
    ? `  const reveal: CommandHandlerRegistration<{ id: string }, ${secretsType(c)}> = {
    command: ${revealCommand(c)},
    access: { permission: ${q(perm(c, 'reveal'))} },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row${hidden(c, 'row')}) throw new NotFoundError(${q(`${c.label} bulunamadı.`)})
      ctx.audit.resource(RESOURCE, row.id)
      return { ${secrets.map((f) => `${f.name}: row.${f.column}`).join(', ')} }
    },
  }

`
    : ''
}${moveHandler(c, result)}${
  c.seeds?.length
    ? `  const loadDefaults: CommandHandlerRegistration<Record<string, never>, { added: number }> = {
    command: Load${seedsName(c)},
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of ${seedsName(c)}) {
        if (await table.findOne({ ${code!.column}: seed.${code!.name} })) continue
        const now = ctx.now().toISOString()
        const id = ctx.newId()
        await table.insert({
          id,
          company_id: ctx.companyId!,${number ? `\n          ${number.column}: await ctx.sequences.next(${sequenceName(c)}.code),` : ''}
          ...columnsOf(seed),${system('          ')}${m ? `\n          status: ${machineName(c)}.initial,` : ''}${approvalValues('          ')}${totals.map((t) => `\n          ${t.column}: null,`).join('')}
          version: 1,
          created_at: now,
          updated_at: now,
        })
        ctx.audit.resource(RESOURCE, id)
        added++
      }
      return { added }
    },
  }

`
    : ''
}  return [create, update, remove${secrets.length ? ', reveal' : ''}${c.features.board?.link ? ', move' : ''}${c.seeds?.length ? ', loadDefaults' : ''}${m ? m.transitions.map((t) => `, transition(table, ${L ? 'lines, ' : ''}${actions ? 'actions, ' : ''}${askedRefs.length ? 'refs, ' : ''}${transitionCommand(c, t.id)}, ${q(t.id)}${teamsArg(c)})`).join('') : ''}]
}
`
}

// --- Bağlantı adaptörü -------------------------------------------------------------------------

/** relation alanlarının varlık denetimi: aynı modülde tablo, başka modülde contracts sorgusu. */
export function refsAdapter(c: EntityContext, tables: { readonly type: string; readonly file: string }): string {
  const fields = checkedRelations(c)
  const targets = relationTargets(c, fields)
  const props = [...new Set(targets.flatMap((r) => (r.module ? [] : [r.tableProp!])))]
  const imports = foreignImports(targets, (r) => r.getQuery!)
  const params = [
    ...(props.length ? [`t: Pick<${tables.type}, ${props.map(q).join(' | ')}>`] : []),
    ...(imports.length ? ['bus: () => QueryBus'] : []),
  ]
  return `/** ${c.pluralLabel}: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
${[
  ...(imports.length ? ["import type { QueryBus } from '@atlas/sdk'"] : []),
  ...imports,
  `import type { ${c.pascal}Refs } from '../../application/${c.name}.ts'`,
  ...(props.length ? [`import type { ${tables.type} } from '../../application/${tables.file}'`] : []),
].join('\n')}

export const ${c.camel}Refs = (${params.join(', ')}): ${c.pascal}Refs => ({
${fields
  .map((f) => {
    const r = c.relations[f.name]!
    return r.module
      ? `  ${f.name}: (id) => bus().ask(${queryName(r, r.getQuery!)}, { ${r.getKey ? `${r.getKey}: id` : 'id'} }),`
      : `  ${f.name}: (id) => t.${r.tableProp}.findOne({ id }),`
  })
  .join('\n')}${linkAdapters(c, (r, id) => `bus().ask(${queryName(r, r.getQuery!)}, { ${r.getKey ? `${r.getKey}: ${id}` : id} })`).map((l) => `\n${l}`).join('')}
})
`
}
/** composition root'taki çağrı: transferRefs(t, bus) */
export const refsCall = (c: EntityContext, tables: string): string =>
  `${c.camel}Refs(${[
    ...(relationTargets(c, checkedRelations(c)).some((r) => !r.module) ? [tables] : []),
    ...(relationTargets(c, checkedRelations(c)).some((r) => r.module) ? ['bus'] : []),
  ].join(', ')})`

// --- Controller -------------------------------------------------------------------------------

function displayValue(c: EntityContext, f: Field, v: string): string {
  if (f.type === 'select') return `optionLabel(${selectOptions(c, f)}, ${v})`
  if (f.type === 'relation') return `optionLabel(${relationVar(c.relations[f.name]!)}, ${v})`
  if (f.type === 'bool') return `${v} ? 'Evet' : 'Hayır'`
  if (f.type === 'date') return `dmy(${v})`
  if (f.type === 'money') return `money(${v})`
  if (f.type === 'decimal') return `num(${v})`
  if (f.type === 'int') return `${v} === null ? '' : String(${v})`
  return v
}


/** Kopyada boş başlayan alanlar: benzersiz, gizli ve izne bağlı değerler */
const notCopied = (c: EntityContext) => {
  const single = new Set(c.design.unique.flatMap((set) => (set.length === 1 ? set : [])))
  return inputFields(c.fields).filter((f) => ['code', 'secret'].includes(f.type) || f.permission || single.has(f))
}
const copyAction = (c: EntityContext, start: string): string => {
  const skipped = notCopied(c)
  // Satırların kimliği yeni kayda taşınmaz.
  const changes = [...skipped.map((f) => `${f.name}: ''`), ...(c.lines ? ["lines: source.lines.map((l) => ({ ...l, id: '' }))"] : [])]
  const values = changes.length ? `{ ...source, ${changes.join(', ')} }` : 'source'
  return `/** Yeni kayıt formu; \`?from=<kayıt>\` ile var olan kaydın değerleri dolu gelir.${skipped.length ? ` ${skipped.map((f) => f.label).join(', ')} kopyalanmaz.` : ''} */
export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const from = ctx.query.from
  if (typeof from !== 'string' || !from) return form(ctx, undefined, ${start}, {})
  const source = valuesOf(await ctx.queries.ask(Get${c.pascal}, { id: from }))
  return form(ctx, undefined, ${values}, {})
}`
}

export function controller(c: EntityContext): string {
  const selfPick = ownFieldOf(c)
  const key = keyField(c.fields)
  const title = titleOf(c)
  const listed = listedFields(c)
  const L = c.lines?.entity
  const totals = totalsOf(c)
  const system = readOnlyFields(c)
  const asked = new Set(askedFields(c).map((f) => f.name))
  const asks = hasAsks(c)
  const needs = (t: string) => [...listed, ...system].some((f) => f.type === t) || totals.some((x) => x.type === t) || c.features.measures.some((x) => x.type === t)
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
  const targets = relationTargets(c)
  const bulkAsked = askingSteps(c).filter((t) => c.features.bulk.includes(t.id)).flatMap((t) => asksOf(c, t.id))
  const listTargets = targets.filter((r) => [...listed, ...bulkAsked].some((f) => c.relations[f.name]?.key === r.key))
  const ownImports = new Set(targets.filter((r) => !r.module).map((r) => r.listQuery))
  const choices = selects(c).length > 0 || targets.length > 0
  const listChoices = [...listed, ...system].some((f) => f.type === 'select' || f.type === 'relation')
  const optionsOf = (r: Relation) => {
    const label =
      r.labels.length > 1
        ? `[${r.labels.map((l) => `d.${l}`).join(', ')}].filter(Boolean).join(' · ')`
        : `d.${r.labels[0]}`
    // Başka modülün listesi modülün kendi sorgusundan gelir (infrastructure/adapters/<kayıt>-links.ts).
    if (r.module)
      return `const ${relationName(r)}Options = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(${choicesQuery(c)}, { source: ${q(relationName(r))} }))`
    return `const ${relationName(r)}Options = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(${queryName(r, r.listQuery)}, {})).map((d) => ({ value: d.id, label: ${label} || d.id }))
  )`
  }
  const choiceHelpers = [
    ...(choices ? ['interface Option {\n  readonly value: string\n  readonly label: string\n}'] : []),
    ...(listChoices
      ? [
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
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: 'Listede olmayan kayıt' }]
${
  c.fields.some((f) => !f.readOnly && selfPick(f))
    ? `
/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: 'Ben' }, ...options]
`
    : ''
}`,
          ...targets.map(optionsOf),
        ]
      : []),
  ]
  const editable = `record ? canUpdate${c.machine ? ' && open' : ''} : canCreate`
  const totalText = (t: LineTotal, v: string) => (t.type === 'money' ? `money(${v})` : t.type === 'decimal' ? `num(${v})` : v)
  // Tutar toplamı büyük yazılır; yoksa bütün toplamlar aynı ağırlıktadır.
  const grand = totals.find((t) => t.field === 'amount')
  const totalRow = (t: LineTotal) => `{ label: ${q(t.label)}, value: ${totalText(t, `record.${t.name}`)} }`
  const inputs = inputFields(c.fields)
  const secrets = secretFields(c)
  const defaults = inputs.filter((f) => f.default !== undefined && f.default !== '')
  const today = defaults.some((f) => f.default === 'today')
  const me = defaults.some((f) => f.default === ME && f.type === 'relation')
  const seeds = c.seeds?.length ? seedsName(c) : undefined
  const inputValue = (f: Field) => {
    if (f.type === 'bool') return `${f.name}: v.${f.name} === 'true'`
    if (isTextual(f)) return `${f.name}: v.${f.name}`
    if (f.type === 'int') return `...(v.${f.name} ? { ${f.name}: Number(v.${f.name}) } : {})`
    return `...(v.${f.name} ? { ${f.name}: v.${f.name} } : {})`
  }
  const guards = [...Map.groupBy(guardedFields(c), (f) => f.permission!)]
  const guardHelper = guards.length
    ? `
/** Görme izni olmayan alanlar ekranda ve dışa aktarmada yer almaz; değerlerini sorgu zaten boş döner. */
export async function ${withheldName(c)}(ctx: Pick<HttpRequestContext, 'can'>): Promise<readonly string[]> {
  const out: string[] = []
${guards.map(([id, list]) => `  if (!(await ctx.can(${q(perm(c, fieldAction(id)))}))) out.push(${list.map((f) => q(f.name)).join(', ')})`).join('\n')}
  return out
}
`
    : ''
  const bulk = c.features.bulk
  const bulkAsks = askingSteps(c).filter((t) => bulk.includes(t.id))
  const bulkHelper = bulk.length
    ? `
/** Listede seçilen kayıtlarda çalışan işlemler (ADR-0023) ve hangi kayıtta yapılabildikleri */
const BULK = [
${bulk
  .map((id) => {
    const step = m?.transitions.find((t) => t.id === id)
    const ready = step ? `(d) => [${step.from.map(q).join(', ')}].includes(d.status)` : m ? `(d) => d.status === ${M}.initial` : ''
    return `  { id: ${q(id)}, text: ${q(step?.label ?? 'Sil')}, icon: ${q(step ? 'ti ti-arrow-right' : 'ti ti-trash')}, danger: ${!step}${ready ? `, ready: ${ready}` : ''} },`
  })
  .join('\n')}
] as const satisfies ReadonlyArray<{ id: string; text: string; icon: string; danger: boolean${m ? `; ready: (d: ${c.pascal}Dto) => boolean` : ''} }>
type BulkId = (typeof BULK)[number]['id']

/** İzni olan işlemler; izin tekli düğmeyle aynıdır. */
async function bulkActions(ctx: HttpRequestContext) {
  const allowed = await Promise.all(BULK.map((b) => ctx.can(\`${c.module.id}.${c.name}.\${b.id}\`)))
  return BULK.filter((_b, i) => allowed[i]).map((b) => ({ ...b, modal: \`bulk_\${b.id.replaceAll('-', '_')}\`, href: ctx.url(\`\${PREFIX}.bulk-\${b.id}\`), back: listState(ctx.query) }))
}
type BulkAction = Awaited<ReturnType<typeof bulkActions>>[number]
/** Satırın seçim kutusu: yapılabilen işlemler; hiçbiri yoksa kutu çıkmaz. */
const pickOf = (d: ${c.pascal}Dto, actions: readonly BulkAction[]) => ({ version: d.version, bulk: actions${m ? '.filter((b) => b.ready(d))' : ''}.map((b) => b.id).join(' ') })

/** Seçilen her kayıt tekli düğmenin komutuyla, kendi işleminde çalışır; yapılamayanlar nedeniyle gösterilir. */
export function bulk(action: BulkId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {${
        bulkAsks.length
          ? `
    // Boş bırakılan isteğe bağlı bilgi kayıtları değiştirmez.
    const asked = Object.fromEntries((action in ASKS ? ASKS[action as TransitionId]! : []).map((name) => [name, str(ctx.body[name])] as const).filter(([, v]) => v))`
          : ''
      }
    const run = (p: BulkPick) => ${(() => {
      const remove = `ctx.commands.dispatch(Delete${c.pascal}, { id: p.id })`
      const step = `ctx.commands.dispatch(TRANSITIONS[action], { ...p${bulkAsks.length ? ', ...asked' : ''} })`
      return bulk.length === 1 ? (bulk[0] === 'delete' ? remove : step) : bulk.includes('delete') ? `(action === 'delete' ? ${remove} : ${step})` : step
    })()}
    const { done, failed } = await runBulk(bulkPicks(ctx.body), run${bulkAsks.length ? `, { ${[...new Map(bulkAsks.flatMap((t) => asksOf(c, t.id)).map((f) => [f.name, f.label])).entries()].map(([n, l]) => `${n}: ${q(l)}`).join(', ')} }` : ''})
    const back = new URLSearchParams(listState(Object.fromEntries(new URLSearchParams(str(ctx.body.back)))))
    if (done) back.set('done', String(done))
    const list = \`\${ctx.url(\`\${PREFIX}.index\`)}\${back.size ? \`?\${back}\` : ''}\`
    if (!failed.length) return respond.redirect(list)
    // Silinmiş ya da artık görünmeyen kaydın adı okunamaz.
    const label = (id: string) => ctx.queries.ask(Get${c.pascal}, { id }).then((d) => ${title ? `[...new Set([${[...new Set([key, title].flatMap((f) => (f ? [`d.${f.name}`] : [])))].join(', ')}])].filter(Boolean).join(' · ') || id` : `d.id`}, () => id)
    return respond.view(
      ${q(`${c.module.id}::${c.plural}/bulk`)},
      {
        title: \`\${BULK.find((b) => b.id === action)!.text}: yapılamayan kayıtlar\`,
        done,
        failed: await Promise.all(failed.map(async (f) => ({ ...f, label: await label(f.id), href: ctx.url(\`\${PREFIX}.show\`, { id: f.id }) }))),
        links: { index: list },
      },
      done ? 200 : 422
    )
  }
}
`
    : ''
  const askOptions = bulkAsked.flatMap((f) => (f.type === 'select' ? [`${f.name}: ${selectOptions(c, f)}`] : f.type === 'relation' ? [`${f.name}: ${relationVar(c.relations[f.name]!)}`] : []))
  const bulkEntry = bulk.length ? `\n    bulk: actions,\n    message: bulkMessage(ctx.query),${askOptions.length ? `\n    options: { ${[...new Set(askOptions)].join(', ')} },` : ''}` : ''
  const withheldEntry = guards.length ? `\n    withheld: await ${withheldName(c)}(ctx),` : ''
  const indexAction = () => {
    const isPaged = paged(c)
    const relations = isPaged && searchable(c).some((f) => f.type === 'relation')
    const loads = [
      ...(isPaged ? [] : [['rows', `ctx.queries.ask(List${c.pluralPascal}, {})`]]),
      ['[canCreate]', 'can(ctx)'],
      ...(bulk.length ? [['actions', 'bulkActions(ctx)']] : []),
      ...(c.output.export ? [['reports', 'outputs(ctx)']] : []),
      ...listTargets.map((r) => [relationVar(r), `${relationName(r)}Options(ctx)`]),
    ] as Array<[string, string]>
    const read = `  const [${loads.map(([name]) => name).join(', ')}] = await Promise.all([\n${loads.map(([, load]) => `    ${load},`).join('\n')}\n  ])`
    const cells = [
      ...listed.map((f) => displayValue(c, f, `d.${f.name}`)),
      ...totals.map((t) => totalText(t, `d.${t.name}`)),
      ...(m ? ['statusLabel(d.status)'] : []),
    ].join(', ')
    const row = (indent: string) => `({
${indent}  id: d.id,
${indent}  cells: [${cells}],${m ? `\n${indent}  tone: stateTone(${M}, d.status),` : ''}${bulk.length ? `\n${indent}  ...pickOf(d, actions),` : ''}
${indent}})`
    const code = c.fields.find((f) => f.type === 'code')?.name
    return `${isPaged && !relations ? `/** Hızlı süzgecin alanları */\nconst FIELDS${searchable(c).length ? '' : ': readonly ListField[]'} = [\n${listFields(c).replace(/^ +/gm, '  ')}\n]\n\n` : ''}export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
${read}${
      isPaged
        ? `${relations ? `\n  const fields = [\n${listFields(c)}\n  ]` : ''}
  const grid = pageRequest(ctx.query, ${relations ? 'fields' : 'FIELDS'})
  const page = await ctx.queries.ask(Page${c.pluralPascal}, { grid })`
        : c.features.owner
          ? `\n  const shown = ${c.camel}Mine(ctx, rows)`
          : ''
    }
  return respond.view(${q(`${c.module.id}::${c.plural}/index`)}, {
    canCreate,${bulkEntry}${withheldEntry}${hasViews(c) ? `\n    views: ${c.camel}Views(ctx, 'index'),` : ''}${c.output.export ? '\n    reports,' : ''}${seeds ? `\n    // Kodu listede olmayan hazır kayıt varsa düğme görünür.\n    loadable: canCreate && ${seeds}.some((s) => !rows.some((d) => d.${code} === s.${code})),` : ''}
${
  isPaged
    ? `    ...pageGrid(grid, page, ${relations ? 'fields' : 'FIELDS'}, (d) => ${row('    ')}),`
    : `    ...gridPage(
      ctx.query,
      ${m ? `openRows(ctx.query, ${c.features.owner ? 'shown' : 'rows'}, openStates(${M}))` : c.features.owner ? 'shown' : 'rows'}.map((d) => ${row('      ')}),
      [
${gridFields(c)}
      ]
    ),`
}
    links: { create: ctx.url(\`\${PREFIX}.new\`),${seeds ? ' defaults: ctx.url(`${PREFIX}.defaults`),' : ''} show: (id: string) => ctx.url(\`\${PREFIX}.show\`, { id }) },
  })
}`
  }
  return `/** ${c.module.name} · ${c.pluralLabel}: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
${targets.length ? "import { AuthorizationError } from '@atlas/kernel'\n" : ''}import { ${bulk.length ? 'bulkMessage, bulkPicks, ' : ''}${paged(c) ? '' : 'gridPage, '}${bulk.length ? 'listState, ' : ''}${today ? 'localDate, ' : ''}${!paged(c) && m ? 'openRows, openStates, ' : ''}${paged(c) ? 'pageGrid, pageRequest, ' : ''}${m ? 'processSteps, respond, stateTone' : 'respond'}, ${bulk.length ? 'runBulk, type BulkPick, ' : ''}${asks ? 'type CommandDefinition, ' : ''}type HttpRequestContext, type HttpResponse${paged(c) && !searchable(c).length ? ', type ListField' : ''} } from '@atlas/sdk'
import {
  ${[
    `Create${c.pascal}`,
    `Delete${c.pascal}`,
    `Get${c.pascal}`,
    `${paged(c) ? 'Page' : 'List'}${c.pluralPascal}`,
    `Update${c.pascal}`,
    ...(secrets.length ? [revealCommand(c)] : []),
    ...(seeds ? [seeds, `Load${seeds}`] : []),
    ...(m ? [...m.transitions.map((t) => transitionCommand(c, t.id)), M] : []),
    ...selects(c).map((f) => selectOptions(c, f)),
    ...[...ownImports].filter((n) => paged(c) || n !== `List${c.pluralPascal}`),
    ...(targets.some((r) => r.module) ? [choicesQuery(c)] : []),
    ...(hasLookups(c) ? [linkedQuery(c)] : []),
    ...(c.features.customFields ? [customFieldsQuery(c)] : []),
    ...(c.access.panelSlot ? [panelSlotName(c)] : []),
    ...(L ? [`type ${detailType(c)}`, `type ${commandInput(c)}`, ...(bulk.length ? [`type ${c.pascal}Dto`] : [])] : [`type ${c.pascal}Dto`, `type ${c.pascal}Input`]),
  ].join(',\n  ')},
} from '../../../contracts/index.ts'
${L ? `import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './${L.name}.ts'\n` : ''}import { ${[...(inputs.some((f) => f.type === 'bool') ? ['flag'] : []), 'formFailure', ...(asks || bulk.length || inputs.some((f) => f.type !== 'bool') ? ['str'] : []), 'type FormFailure'].join(', ')} } from '../form-errors.ts'

const PREFIX = ${q(c.plural)}
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can(${q(perm(c, 'create'))}), ctx.can(${q(perm(c, 'update'))}), ctx.can(${q(perm(c, 'delete'))})])
${[...fmt, ...choiceHelpers].join('\n')}${
    m
      ? `
const statusLabel = (id: string) => ${M}.states.find((st) => st.id === id)?.label ?? id
${transitionsTable(c)}
type TransitionId = keyof typeof TRANSITIONS
${
  asks
    ? `/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
${askingSteps(c).map((t) => `  ${q(t.id)}: [${t.ask!.map((a) => q(a.field)).join(', ')}],`).join('\n')}
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: ${detailType(c)}): Record<string, string> => ({
  ${askedFields(c).map((f) => formValue(c.fields.find((x) => x.name === f.name)!)).join(',\n  ')},
})
`
    : ''
}
/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ${detailType(c)}) {
  const allowed = await Promise.all(${M}.transitions.map((t) => ctx.can(\`${c.module.id}.${c.name}.\${t.id}\`)))
  return {
    steps: processSteps(${M}, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(${M}, record.status) },
    actions: ${M}.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,${asks ? '\n          ask: t.id in ASKS,' : ''}
          disabled: !ready,
          title: ready ? t.label : \`Bu durumda yapılamaz (şu an: \${statusLabel(record.status)})\`,
        }
      }),
  }
}
`
      : ''
  }${
    hasApproval(c)
      ? `
/** Onay bandı: bekleyen talebin bağlantısı ya da son reddin nedeni. */
const approvalState = (d: ${detailType(c)}) =>
  d.approvalRequestId
    ? { variant: 'info', text: 'Kayıt onay bekliyor.', href: \`/base/approvals/\${d.approvalRequestId}\` }
    : d.approvalNote
      ? { variant: 'warning', text: d.approvalNote, href: '' }
      : null
`
      : ''
  }${
    c.output.export
      ? `
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [${c.output.reports.length ? 'canReport, ' : ''}canExport] = await Promise.all([${c.output.reports.length ? `ctx.can(${q(perm(c, 'report'))}), ` : ''}ctx.can(${q(perm(c, 'export'))})])
  return [
${c.output.reports.map((r) => `    ...(canReport ? [{ text: ${q(r.label)}, icon: 'ti ti-chart-bar', href: ctx.url(\`\${PREFIX}.report-${r.id}\`) }] : []),\n`).join('')}    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(\`\${PREFIX}.export\`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}
`
      : ''
  }${guardHelper}${bulkHelper}${viewsController(c)}${customController(c)}

${indexAction()}

interface Values {
  ${inputs.map((f) => `${f.name}: string`).join('\n  ')}${L ? '\n  lines: LineValues[]' : ''}${c.features.customFields ? '\n  custom?: Record<string, unknown> | undefined' : ''}
}

async function form(
  ctx: HttpRequestContext,
  record: ${detailType(c)} | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string${secrets.length ? '; revealed?: boolean' : ''}${asks ? '; asking?: { id: TransitionId; values: Record<string, string> }' : ''} },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)${
    secrets.length
      ? `\n  const revealable = !extra.revealed && [${secrets.map((f) => `record?.${f.name}`).join(', ')}].some(Boolean) && (await ctx.can(${q(perm(c, 'reveal'))}))`
      : ''
  }${
    targets.length
      ? `\n  const [${targets.map(relationVar).join(', ')}] = await Promise.all([${targets.map((r) => `${relationName(r)}Options(ctx)`).join(', ')}])`
      : ''
  }${
    m
      ? `
  const open = !record || ${editableStates(c).length ? `(${M}.editable as readonly string[]).includes(record.status)` : `record.status === ${M}.initial`}
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }`
      : ''
  }${L ? `\n  const editable = ${editable}` : ''}${
    c.access.panelSlot
      ? `\n  const panels = record ? await ctx.panels(${panelSlotName(c)}, { ${c.camel}Id: record.id${m ? ', status: record.status' : ''} }) : []`
      : ''
  }
  return respond.view(
    ${q(`${c.module.id}::${c.plural}/form`)},
    {
      record: record ?? null,
      title: record ? ${title ? `record.${title.name}` : q(c.label)} : ${q(`Yeni ${lowerFirst(c.label)}`)},
      number: record ? ${key ? `record.${key.name}` : "''"} : '',
      values,${guards.length ? `\n      withheld: await ${withheldName(c)}(ctx),` : ''}${
        choices
          ? `\n      options: {\n${c.fields
              .filter((f) => !f.readOnly || asked.has(f.name))
              .flatMap((f) =>
                f.type === 'select'
                  ? [`        ${f.name}: ${selectOptions(c, f)},`]
                  : f.type === 'relation'
                    ? [`        ${f.name}: withCurrent(${selfPick(f) && !f.readOnly ? `withMe(ctx, ${relationVar(c.relations[f.name]!)})` : relationVar(c.relations[f.name]!)}, ${f.readOnly ? `record?.${f.name} ?? undefined` : `values.${f.name}`}),`]
                    : []
              )
              .join('\n')}\n      },`
          : ''
      }
      ${L ? `editable,\n      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable)` : `editable: ${editable}`},${totals.length ? `\n      totals: record ? { rows: [${totals.filter((t) => t !== grand).map(totalRow).join(', ')}], grand: ${grand ? totalRow(grand) : 'null'} } : null,` : ''}
${system.length ? `      system: record ? { ${system.map((f) => `${f.name}: ${displayValue(c, f, `record.${f.name}`)}`).join(', ')} } : {},\n` : ''}${asks ? '      asking: null,\n      askValues: record ? askValues(record) : {},\n' : ''}      ${secrets.length ? 'revealable,\n      ' : ''}deletable: !!record && canDelete${m ? (editableStates(c).length ? ` && record.status === ${M}.initial` : ' && open') : ''},${m ? '\n      ...flow,' : ''}${hasApproval(c) ? '\n      approval: record ? approvalState(record) : null,' : ''}${hasLookups(c) ? `\n      linked: record ? await ctx.queries.ask(${linkedQuery(c)}, { id: record.id }) : [],` : ''}${c.access.panelSlot ? '\n      panels,' : ''}${c.features.customFields ? '\n      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),' : ''}${c.features.measures.length ? `\n      measures: record ? [${c.features.measures.map((x) => `{ label: ${q(x.label)}, value: record.${x.name} === null ? '' : ${x.type === 'money' ? `money(record.${x.name})` : `num(record.${x.name})`} }`).join(', ')}] : [],` : ''}
      ...extra,
      links: {
        index: ctx.url(\`\${PREFIX}.index\`),
        action: record ? ctx.url(\`\${PREFIX}.update\`, { id: record.id }) : ctx.url(\`\${PREFIX}.store\`),
        remove: record ? ctx.url(\`\${PREFIX}.delete\`, { id: record.id }) : '',${c.design.copy ? `\n        copy: record && canCreate ? \`\${ctx.url(\`\${PREFIX}.new\`)}?from=\${record.id}\` : '',` : ''}${secrets.length ? `\n        reveal: record ? ctx.url(\`\${PREFIX}.reveal\`, { id: record.id }) : '',` : ''}${
          m ? `\n        act: (t: string) => (record ? ctx.url(\`\${PREFIX}.\${t}\`, { id: record.id }) : ''),` : ''
        }
      },
    },
    status
  )
}

const valuesOf = (d: ${detailType(c)}): Values => ({
  ${inputs.map(formValue).join(',\n  ')},${L ? '\n  lines: lineValues(d.lines),' : ''}
})

const read = (ctx: HttpRequestContext): Values => ({
  ${inputs.map((f) => (f.type === 'bool' ? `${f.name}: flag(ctx.body.${f.name}) ? 'true' : ''` : `${f.name}: str(ctx.body.${f.name})`)).join(',\n  ')},${L ? '\n  lines: readLines(ctx),' : ''}
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ${inputs.map(inputValue).join(',\n    ')},${L ? '\n    lines: lineInputs(v.lines),' : ''}${c.features.customFields ? '\n    ...(v.custom ? { custom: v.custom } : {}),' : ''}
  }) as ${commandInput(c)}

${
  defaults.length
    ? `/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (${me ? 'ctx: HttpRequestContext' : ''}): Partial<Values> => ({
  ${defaults.map((f) => `${f.name}: ${f.type === 'date' && f.default === 'today' ? 'localDate(new Date())' : f.type === 'relation' ? "ctx.userId ?? ''" : q(f.type === 'bool' && f.default === 'false' ? '' : f.default!)}`).join(',\n  ')},
})

`
    : ''
}${c.design.copy ? copyAction(c, defaults.length ? (me ? 'defaults(ctx)' : 'defaults()') : '{}') : `export const create = (ctx: HttpRequestContext) => form(ctx, undefined, ${defaults.length ? (me ? 'defaults(ctx)' : 'defaults()') : '{}'}, {})`}
${
  seeds
    ? `
export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(Load${seeds}, {})
  return respond.redirect(ctx.url(\`\${PREFIX}.index\`))
}
`
    : ''
}
export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = ${c.features.customFields ? '{ ...read(ctx), custom: await customInput(ctx) }' : 'read(ctx)'}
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

${
  secrets.length
    ? `/** Gizli alanları açık gösterir. POST'tur: görüntüleme denetim kaydına yazılır, adres geçmişinden yinelenmez. */
export async function reveal(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })
  const secrets = await ctx.commands.dispatch(${revealCommand(c)}, { id: record.id })
  return form(ctx, record, { ...valuesOf(record), ...secrets }, { revealed: true })
}

`
    : ''
}export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })
  const v = ${c.features.customFields ? '{ ...read(ctx), custom: await customInput(ctx) }' : 'read(ctx)'}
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
    const record = await ctx.queries.ask(Get${c.pascal}, { id: ctx.params.id! })${
      asks ? '\n    const asked = ASKS[transition] && Object.fromEntries(ASKS[transition].map((name) => [name, str(ctx.body[name])]))' : ''
    }
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,${asks ? '\n        ...asked,' : ''}
      })
      return respond.redirect(\`\${ctx.url(\`\${PREFIX}.show\`, { id: record.id })}?saved=1\`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error)${asks ? ', ...(asked ? { asking: { id: transition, values: asked } } : {})' : ''} }, 422)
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

/** Listede görünen metin, kod ve bağlantı alanları hızlı filtrede seçilir. */
/** Hazır kayıtlı tanımlar büyümez ve "Hazırları yükle" bütün kodlara bakar; öbür listeler sayfa sayfa okunur. */
const paged = (c: EntityContext) => !c.seeds?.length

/** Listenin süzülebilen kolonları */
const searchable = (c: EntityContext) =>
  listedFields(c)
    .filter((f) => !f.permission && ['text', 'code', 'number', 'relation', 'secret'].includes(f.type))
    .filter((f) => ['text', 'code', 'number', 'relation'].includes(f.type) || indexColumn(f))

/** Listenin hazır görünümleri; hazır kayıtlı listede kaydı açan kişi aranmaz. */
export function listDefinition(c: EntityContext): string {
  const views = [...(paged(c) || c.features.owner ? ['mine: true'] : []), ...(c.machine ? ['open: true'] : [])]
  return views.length ? `{ ${views.join(', ')} }` : '{}'
}

function pageHandler(c: EntityContext, order: string): string {
  if (!paged(c)) return ''
  const totals = totalsOf(c).length > 0
  const { owner } = c.features
  const mine = owner ? `[{ ${owner.column}: ctx.principal?.userId ?? '' }]` : 'async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }]'
  const open = c.machine ? `, open: [{ status: { in: openStates(${machineName(c)}) } }]` : ''
  return `  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<${c.pascal}Dto>> = {
    query: Page${c.pluralPascal},
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { ${owner ? `anyOf: [await ${c.camel}Scope(ctx${teamsArg(c)})], ` : ''}views: { mine: ${mine}${open} }, orderBy: ${order} },
        grid,
        { ${searchable(c).map((f) => `${f.name}: ${f.type === 'secret' ? `({ term }) => [{ ${f.column}: normalizeSecret(term, ${q(f.format!)}) }]` : q(f.column)}`).join(', ')} }
      )
      return { ...found, rows: ${totals ? `(await with${c.pascal}Totals(lines, found.rows))` : 'found.rows'}.map(to${c.pascal})${mapShown(c)} }
    },
  }
`
}

/** Denetleyicideki süzgeç alanları; bağlı kayıtta etiketi eşleşen kayıtlar aranır. */
const listFields = (c: EntityContext) =>
  searchable(c)
    .map((f) => `    { value: ${q(f.name)}, label: ${q(f.type === 'secret' ? `${f.label} (tamamı)` : f.label)}${f.type === 'relation' ? `, options: ${relationVar(c.relations[f.name]!)}` : ''} },`)
    .join('\n')

const gridFields = (c: EntityContext) =>
  listedFields(c)
    .flatMap((f, i) =>
      !f.permission && (f.type === 'text' || f.type === 'code' || f.type === 'number' || f.type === 'relation')
        ? [`        { value: ${q(f.name)}, label: ${q(f.label)}, text: (r) => r.cells[${i}]! },`]
        : []
    )
    .join('\n')

/** İzne bağlı alanın parçası yalnızca izni olana çizilir. */
const guardedMarkup = (f: Field, markup: string, indent: string): string =>
  f.permission ? `${indent}@if(!withheld.includes(${q(f.name)}))\n${indent}  ${markup}\n${indent}@end` : `${indent}${markup}`

/** Formda alanın çizilme koşulu: izne bağlı alan izni olana, sistemin yazdığı alan kayıt açılınca görünür. */
const formCondition = (f: Field): string => [...(f.permission ? [`!withheld.includes(${q(f.name)})`] : []), ...(f.readOnly ? ['record'] : [])].join(' && ')

export function listView(c: EntityContext): string {
  const listed = listedFields(c)
  // Kayda bağlantı izinden bağımsız bir sütundadır.
  const bulk = c.features.bulk
  const grouped = c.output.export || hasViews(c) || bulk.length > 0
  const firstShown = Math.max(0, listed.findIndex((f) => !f.permission))
  const totals = totalsOf(c)
  const head = listed
    .map((f) => guardedMarkup(f, `<th scope="col"${isNumeric(f) ? ' class="ax-num"' : ''}>${f.label}</th>`, '        '))
    .join('\n')
    .concat(totals.map((t) => `\n        <th scope="col" class="ax-num">${t.label}</th>`).join(''))
    .concat(c.machine ? '\n        <th scope="col">Durum</th>' : '')
  const cells = listed
    .map((f, i) => {
      const cls = isNumeric(f)
        ? ' class="ax-num"'
        : f.type === 'code' || f.type === 'date' || f.type === 'number'
          ? ' style="white-space: nowrap"'
          : ''
      const value = i === firstShown ? `<a href="{{ links.show(r.id) }}">{{ r.cells[${i}] || 'Aç' }}</a>` : `{{ r.cells[${i}] }}`
      return guardedMarkup(f, `<td${cls}>${value}</td>`, '          ')
    })
    .join('\n')
    .concat(totals.map((_t, i) => `\n          <td class="ax-num">{{ r.cells[${listed.length + i}] }}</td>`).join(''))
    .concat(
      c.machine
        ? `\n          <td>\n            @!component('ui::components/badge', { text: r.cells[${listed.length + totals.length}], variant: r.tone })\n          </td>`
        : ''
    )
  return `{{-- ${c.module.name} · ${c.pluralLabel} (üreten: atlas make:entity) --}}
@component('ui::components/layout')
  @!component('ui::components/action_pane', {
    tabs: [{ label: ${q(c.pluralLabel)}, active: true }],
    groups: ${grouped ? '[...(' : ''}canCreate ? [{ caption: 'Kayıt', items: [{ text: ${q(`Yeni ${lowerFirst(c.label)}`)}, icon: 'ti ti-plus', variant: 'primary', href: links.create }${c.seeds?.length ? ", ...(loadable ? [{ text: 'Hazır kayıtları ekle', icon: 'ti ti-download', type: 'submit', form: 'defaults-form' }] : [])" : ''}] }] : []${grouped ? ')' : ''}${bulk.length ? ", ...(bulk.length && rows.some((r) => r.bulk) ? [{ caption: 'Seçilenler', items: bulk.map((b) => ({ text: b.text, icon: b.icon, variant: b.danger ? 'danger' : undefined, disabled: true, attributes: { 'data-bulk-button': b.id, 'x-on:click': \"$dispatch('open-modal', '\" + b.modal + \"')\" } })) }] : [])" : ''}${hasViews(c) ? ", { caption: 'Görünüm', items: views }" : ''}${c.output.export ? ", ...(reports.length ? [{ caption: 'Veri', items: reports }] : [])" : ''}${grouped ? ']' : ''}
  })${
    c.seeds?.length
      ? `
  @if(loadable)
    <form id="defaults-form" method="POST" action="{{ links.defaults }}" data-turbo="false" hidden>
      {{ csrfField() }}
    </form>
  @end`
      : ''
  }
  @!component('ui::components/page_header', { title: ${q(c.pluralLabel)}, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)} }], meta: [{ text: grid.total + ' kayıt' }] })
${
    bulk.length
      ? `  @if(message)
    @!component('ui::components/alert', { variant: 'success', message: message, layout: 'singleline' })
    <div style="height: 12px"></div>
  @end
`
      : ''
  }  @if(grid.shown)
    @component('ui::components/data_table', grid)
      @slot('header')
${bulk.length ? '        <th scope="col" class="ax-grid__check" data-no-filter><input type="checkbox" class="ax-native-choice" aria-label="Tümünü seç" data-bulk-all /></th>\n' : ''}${head}
      @end
      @each(r in rows)
        <tr>
${
    bulk.length
      ? `          <td class="ax-grid__check">
            @if(r.bulk)
              <input type="checkbox" class="ax-native-choice" name="pick_{{ r.id }}" value="{{ r.version }}" data-bulk-pick="{{ r.bulk }}" aria-label="{{ r.cells[${firstShown}] || 'Kaydı' }} seç" autocomplete="off" />
            @end
          </td>
`
      : ''
  }${cells}
        </tr>
      @end
    @end
  @else
    @!component('ui::components/empty_state', { icon: ${q(c.icon)}, title: 'Henüz kayıt yok', description: ${q(`İlk kaydı "Yeni ${lowerFirst(c.label)}" düğmesiyle açın.`)} })
  @end${bulkDialogs(c)}
@end
`
}

/** Alanın iletişim kutusundaki hâli: kimliği formdakiyle çakışmaz, değeri kayıttan ya da son denemeden gelir. */
function askControl(step: string, f: Field): string {
  const value = `asked(${q(step)}, ${q(f.name)})`
  const common = `id: ${q(`ask-${step}-${f.name}`)}, name: ${q(f.name)}, label: ${q(f.label)}, value: ${value}, error: askError(${q(step)}, ${q(f.name)})${f.required ? ', required: true' : ''}${rangeHint(f)}`
  switch (f.type) {
    case 'textarea':
      return `@!component('ui::components/textarea', { ${common}, rows: 3 })`
    case 'bool':
      return `@!component('ui::components/switch', { id: ${q(`ask-${step}-${f.name}`)}, name: ${q(f.name)}, value: 'true', checked: ${value} === 'true', label: ${q(f.label)} })`
    case 'select':
    case 'relation':
      return `@!component('ui::components/select', { ${common}, options: options.${f.name} })`
    case 'date':
      return `@!component('ui::components/datepicker', { ${common} })`
    case 'int':
      return `@!component('ui::components/input', { ${common}, ${intLimits(f)} })`
    case 'decimal':
    case 'money':
      return `@!component('ui::components/input', { ${common}, inputmode: 'decimal' })`
    default:
      return `@!component('ui::components/input', { ${common}${formatType(f)} })`
  }
}

/** Toplu işlemlerin onay kutuları; bilgi isteyen düğme bilgiyi bir kez sorar. */
function bulkDialogs(c: EntityContext): string {
  if (!c.features.bulk.length) return ''
  const asking = askingSteps(c).filter((t) => c.features.bulk.includes(t.id))
  return `${asking.length ? "\n  @let(asked = () => '')\n  @let(askError = () => '')" : ''}
  @each(b in bulk)
    @component('ui::components/bulk_dialog', { ...b, csrf: csrfField() })${asking
      .map(
        (t) => `
      @if(b.id === ${q(t.id)})
${asksOf(c, t.id).map((f) => `        ${askControl(t.id, f)}`).join('\n')}
      @end`
      )
      .join('')}
    @end
  @end`
}

/** Toplu işlemde yapılamayan kayıtlar */
export const bulkView = (c: EntityContext): string => `{{-- ${c.module.name} · ${c.pluralLabel}: toplu işlemde yapılamayanlar (üreten: atlas make:entity) --}}
@component('ui::components/layout')
  @!component('ui::components/action_pane', { backUrl: links.index, tabs: [{ label: 'Toplu işlem', active: true }] })
  @!component('ui::components/page_header', { title: title, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)}, url: links.index }, { label: 'Toplu işlem' }] })
  @!component('ui::components/bulk_result', { done: done, failed: failed })
@end
`

const askModal = (step: string) => `ask_${step.replace(/-/g, '_')}`

/** Bilgi isteyen düğmelerin iletişim kutuları; hata olursa kutu yazılanlarla yeniden açılır. */
function askDialogs(c: EntityContext): string {
  if (!hasAsks(c)) return ''
  return `
  @let(asked = (step, name) => (asking && asking.id === step ? asking.values[name] : askValues[name]))
  @let(askError = (step, name) => (asking && asking.id === step && failure ? failure.fields[name] : ''))
  @if(record)${askingSteps(c)
      .map(
        (t) => `
    @if(actions.some((a) => a.id === ${q(t.id)} && !a.disabled))
      <div x-data="{ ${askModal(t.id)}: {{ asking && asking.id === ${q(t.id)} ? 'true' : 'false' }} }">
        @component('ui::components/modal', { id: ${q(askModal(t.id))}, title: ${q(t.label)}, mode: 'dialog' })
          <form id="act-${t.id}" class="ax-form-group" method="POST" action="{{ links.act(${q(t.id)}) }}" data-turbo="false">
            {{ csrfField() }}
            <input type="hidden" name="version" value="{{ record.version }}" />
${asksOf(c, t.id).map((f) => `            ${askControl(t.id, f)}`).join('\n')}
          </form>
          @slot('footer')
            @!component('ui::components/button', { text: 'Vazgeç', variant: 'secondary', attributes: { 'x-on:click': ${q(`${askModal(t.id)} = false`)} } })
            @!component('ui::components/button', { text: ${q(t.label)}, variant: 'primary', type: 'submit', attributes: { form: ${q(`act-${t.id}`)} } })
          @end
        @end
      </div>
    @end`
      )
      .join('')}
  @end`
}

const rangeHint = (f: Field, hint?: string) => {
  const text = [f.help, hint, f.type === 'code' ? 'Büyük harf, rakam, - ve _' : '', f.type === 'secret' ? 'Maskeli görünür; değiştirmek için tamamını yazın' : '', f.min === undefined && f.max === undefined ? '' : rangeText(f)].filter(Boolean).join('. ')
  return text ? `, hint: ${q(text)}` : ''
}
/** Kullanıcının dolduramadığı alanda sınır söylenmez. */
const systemHint = ({ min: _min, max: _max, ...f }: Field) => rangeHint(f)
/** Biçimli metinde telefon klavyesi ve tarayıcı denetimi */
const INPUT_TYPES: Readonly<Record<TextFormat, string>> = { email: 'email', phone: 'tel', url: 'url', time: 'time' }
const formatType = (f: Field) => (textFormat(f) ? `, type: ${q(INPUT_TYPES[f.format as TextFormat])}` : '')
const intLimits = (f: Field) => `type: 'number', step: '1', min: ${q(f.min ?? '0')}${f.max === undefined ? '' : `, max: ${q(f.max)}`}`

export function formControl(f: Field, hint?: string): string {
  if (f.showWhen) {
    const { showWhen, ...plain } = f
    const { field, values, required } = showWhen
    return `<fieldset class="ax-when" data-when="${field}" data-when-in="${values.join(',')}" {{ ${JSON.stringify(values).replace(/"/g, "'")}.includes(String(values.${field} || false)) ? '' : 'hidden disabled' }}>
            ${formControl({ ...plain, required: required === true }, hint)}
          </fieldset>`
  }
  // Salt okunur alanı sistem yazar; gönderilmez.
  if (f.readOnly)
    return f.type === 'textarea'
      ? `@!component('ui::components/textarea', { name: '', id: ${q(f.name)}, label: ${q(f.label)}, value: system.${f.name}, rows: 3, readonly: true${systemHint(f)} })`
      : `@!component('ui::components/input', { name: '', id: ${q(f.name)}, label: ${q(f.label)}, value: system.${f.name}, readonly: true${systemHint(f)} })`
  // Numara kayıt açılınca verilir; `number` controller'dan gelir.
  if (f.type === 'number')
    return `@!component('ui::components/input', { name: ${q(f.name)}, label: ${q(f.label)}, value: number, placeholder: 'Kaydedince verilir', readonly: true${rangeHint(f)} })`
  const common = `name: ${q(f.name)}, label: ${q(f.label)}, value: values.${f.name}, error: err(${q(f.name)})${f.required ? ', required: true' : ''}${rangeHint(f, hint)}`
  switch (f.type) {
    case 'textarea':
      return `@!component('ui::components/textarea', { ${common}, rows: 3, readonly: !editable })`
    case 'bool':
      return `@!component('ui::components/switch', { name: ${q(f.name)}, value: 'true', checked: values.${f.name} === 'true', label: ${q(f.label)}${f.help ? `, description: ${q(f.help)}` : ''}, disabled: !editable })`
    case 'select':
      return `@!component('ui::components/select', { ${common}, options: options.${f.name}, disabled: !editable })`
    case 'relation':
      return `@!component('ui::components/select', { ${common}, options: options.${f.name}, searchable: true, disabled: !editable })`
    case 'date':
      return `@!component('ui::components/datepicker', { ${common}, disabled: !editable })`
    case 'int':
      return `@!component('ui::components/input', { ${common}, ${intLimits(f)}, readonly: !editable })`
    case 'decimal':
    case 'money':
      return `@!component('ui::components/input', { ${common}, inputmode: 'decimal', readonly: !editable })`
    case 'secret':
      return `@!component('ui::components/input', { ${common}, autocomplete: 'off', readonly: !editable })`
    case 'code':
      return `@!component('ui::components/input', { ${common}, readonly: !editable })`
    default:
      return `@!component('ui::components/input', { ${common}${formatType(f)}, readonly: !editable })`
  }
}

/** Formun bölümleri: bölümü seçilmemiş alanlar kaydın adıyla başta, uzun metinler "Notlar" ile sonda durur. */
export function formSections(fields: readonly Field[], label: string, notes = 'Notlar'): ReadonlyArray<readonly [string, readonly Field[]]> {
  const bySection = Map.groupBy(fields, (f) => f.section ?? (f.type === 'textarea' ? notes : label))
  const middle = [...bySection.keys()].filter((name) => name !== label && name !== notes)
  return [...new Set([label, ...middle, notes])].flatMap((name) => (bySection.has(name) ? [[name, bySection.get(name)!] as const] : []))
}

export function formView(c: EntityContext): string {
  const measureInputs = c.features.measures.length
    ? `
          @each(m in measures)
            @!component('ui::components/input', { name: '', label: m.label, value: m.value, readonly: true, hint: 'Hesaplanır' })
          @end`
    : ''
  const groups = formSections(c.fields, c.label)
  // Hesaplanan ölçüler ilk bölümün sonundadır.
  const group = ([title, fields]: readonly [string, readonly Field[]], first: boolean) => {
    const markup = `        @component('ui::components/field_group', { title: ${q(title)} })
${fields
  .map((f) => {
    const [control, when] = [formControl(f, linkHint(c, f)), formCondition(f)]
    return when ? `          @if(${when})\n            ${control}\n          @end` : `          ${control}`
  })
  .join('\n')}${first ? measureInputs : ''}
        @end`
    // Bütün alanları koşullu bölüm, hiçbiri görünmüyorken boş başlık olarak kalmaz.
    const conditions = fields.map(formCondition)
    return conditions.every(Boolean) && !(first && measureInputs) ? `        @if(${[...new Set(conditions)].map((x) => (x.includes(' && ') ? `(${x})` : x)).join(' || ')})\n${markup}\n        @end` : markup
  }
  return `{{-- ${c.module.name} · ${c.label} kaydı (üreten: atlas make:entity) --}}
@let(err = (k) => failure && failure.fields[k])
@component('ui::components/layout')
  @!component('ui::components/action_pane', {
    backUrl: links.index,
    tabs: [{ label: record ? ${q(c.label)} : ${q(`Yeni ${lowerFirst(c.label)}`)}, active: true }],
    groups: [...(editable || deletable${c.design.copy ? ' || links.copy' : ''} ? [{ caption: 'Kayıt', items: [...(editable ? [{ text: 'Kaydet', icon: 'ti ti-device-floppy', variant: 'primary', type: 'submit', form: 'record-form' }, { text: 'Vazgeç', icon: 'ti ti-x', href: links.index }] : []), ${c.design.copy ? "...(links.copy ? [{ text: 'Kopyala', icon: 'ti ti-copy', href: links.copy }] : []), " : ''}...(deletable ? [{ text: 'Sil', icon: 'ti ti-trash', variant: 'danger', href: links.remove }] : [])] }] : [])${secretFields(c).length ? ", ...(revealable ? [{ caption: 'Gizlilik', items: [{ text: 'Gizli alanları göster', icon: 'ti ti-lock-open', type: 'submit', form: 'reveal-form' }] }] : [])" : ''}${
      c.machine
        ? `, ...(actions.length ? [{ caption: 'Süreç', items: actions.map((a) => ({ text: a.text, icon: 'ti ti-arrow-right', ${
            hasAsks(c)
              ? `...(a.ask ? {} : { type: 'submit', form: 'act-' + a.id }), group: a.group, disabled: a.disabled, attributes: { title: a.title, ...(a.ask ? { 'x-on:click': "$dispatch('open-modal', 'ask_" + a.id.replaceAll('-', '_') + "')" } : {}) }`
              : "type: 'submit', form: 'act-' + a.id, group: a.group, disabled: a.disabled, attributes: { title: a.title }"
          } })) }] : [])`
        : ''
    }]
  })${
    c.machine
      ? `
  @if(record)
    @each(a in ${hasAsks(c) ? 'actions.filter((x) => !x.ask)' : 'actions'})
      <form id="act-{{ a.id }}" method="POST" action="{{ links.act(a.id) }}" data-turbo="false" hidden>
        {{ csrfField() }}
        <input type="hidden" name="version" value="{{ record.version }}" />
      </form>
    @end
  @end
  @!component('ui::components/page_header', { title: title, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)}, url: links.index }, { label: record ? (number || title) : 'Yeni' }] })
  @if(record)
    @!component('ui::components/record_header', { number: number, title: title, badge: badge, steps: steps${totalsOf(c).length ? ', figs: totals ? [totals.grand || totals.rows[0]] : []' : ''} })
  @end`
      : `
  @!component('ui::components/page_header', { title: title, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.pluralLabel)}, url: links.index }, { label: record ? (number || title) : 'Yeni' }] })`
  }
  @include(${q(`${c.module.id}::partials/_messages`)})${approvalBanner(c)}${
    secretFields(c).length
      ? `
  @if(revealable)
    <form id="reveal-form" method="POST" action="{{ links.reveal }}" data-turbo="false" hidden>
      {{ csrfField() }}
    </form>
  @end`
      : ''
  }
  <form id="record-form" method="POST" action="{{ links.action }}" data-turbo="false">
    {{ csrfField() }}
    @if(record)
      <input type="hidden" name="version" value="{{ record.version }}" />
    @end
    @component('ui::components/accordion', { title: 'Genel', open: true })
      <div class="ax-form-grid">
${groups.map((g, i) => group(g, i === 0)).join('\n')}
      </div>
    @end${customView(c)}${linkedView(c)}${c.lines ? `\n    @include(${q(`${c.module.id}::${c.plural}/_lines`)})` : ''}
  </form>${askDialogs(c)}${panelsView(c)}
@end
`
}

export function deleteView(c: EntityContext): string {
  const summary = openFields(c.fields)
    .filter((f) => (isTextual(f) && f.type !== 'textarea' && f.type !== 'secret') || f.type === 'number')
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

const FORMAT_SAMPLES: Readonly<Record<TextFormat, string>> = { email: 'ad@ornek.com', phone: '+90 212 555 00 00', url: 'https://ornek.com', time: '09:30' }
/** Doğrulama için geçerli örnek değer. */
export function sample(f: Field): string {
  switch (f.type) {
    case 'code':
      return q('A-01')
    case 'secret':
      return q(f.format === 'tckn' ? '10000000146' : f.format === 'iban' ? 'TR33 0006 1005 1978 6457 8413 26' : 'Örnek gizli değer')
    case 'text':
    case 'textarea':
      if (textFormat(f)) return q(FORMAT_SAMPLES[f.format as TextFormat])
      return q(`Örnek ${lowerFirst(f.label)}`)
    case 'bool':
      return 'true'
    case 'int':
      return within(f, '3')
    case 'select':
      return q(f.options![0]!.value)
    case 'relation':
      return q('kayit-1')
    case 'date':
      return q('2026-01-31')
    default:
      return q(within(f, '12.5').replace('.', ','))
  }
}

/** Örnek değer sınırların dışındaysa sınırın kendisi */
const within = (f: Field, value: string) => (outOfRange(value, f) ? (f.min ?? f.max!) : value)

export function unitTest(c: EntityContext): string {
  const required = inputFields(c.fields).filter((f) => f.required)
  const seeds = c.seeds?.length ? seedsName(c) : undefined
  const inputs = inputFields(c.fields)
  const code = inputs.find((f) => f.type === 'code')
  const decimal = inputs.find((f) => (f.type === 'decimal' || f.type === 'money') && !f.showWhen && !outOfRange('12.5', f))
  const select = inputs.find((f) => f.type === 'select')
  const secret = inputs.find((f) => indexColumn(f) && !f.showWhen)
  const limited = inputs.find((f) => f.max !== undefined && f.type !== 'int')
  const valid = inputFields(c.fields)
    .map((f) => `${f.name}: ${sample(f)}`)
    .join(', ')
  return `/** ${c.pluralLabel} girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { read${c.pascal}Input } from '../../application/${c.name}.ts'${c.machine || seeds ? `\nimport { ${[...(seeds ? [seeds] : []), ...(c.machine ? [machineName(c)] : [])].join(', ')} } from '../../contracts/index.ts'` : ''}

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
    seeds
      ? `
  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of ${seeds}) expect(read(seed).issues).toEqual([])
    expect(new Set(${seeds}.map((s) => s.${code!.name})).size).toBe(${seeds}.length)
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
    select
      ? `
  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, ${select.name}: 'listede-yok!' }).issues.map((i) => i.path)).toContain(${q(select.name)})
  })
`
      : ''
  }${
    secret
      ? `
  it('gizli alan biçimini denetler, maskeli değeri geçirir', () => {
    expect(read({ ...VALID, ${secret.name}: '123' }).issues.map((i) => i.path)).toContain(${q(secret.name)})
    expect(read({ ...VALID, ${secret.name}: '*********46' }).issues).toEqual([])
  })
`
      : ''
  }${
    limited
      ? `
  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, ${limited.name}: ${q(sumDecimals([limited.max, '1']))} }).issues.map((i) => i.path)).toContain(${q(limited.name)})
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
