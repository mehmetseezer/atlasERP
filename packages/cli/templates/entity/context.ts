/**
 * Kayıt şablonlarının ortak bağlamı ve üretilen koddaki adlar; index.ts (kayıt), lines.ts (satırlar) ve
 * access.ts (modüller arası erişim) buradan okur.
 */
import type { Access } from '../../src/access.ts'
import type { Field } from '../../src/fields.ts'
import type { Lines } from '../../src/lines.ts'
import type { Machine } from '../../src/machine.ts'
import { pascal, q, snake } from '../../src/naming.ts'
import type { Relation } from '../../src/relations.ts'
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
}

/** `entity`: satır tablosunun adları ve alanları (order → order-line). */
export interface LinesContext extends Lines {
  readonly entity: EntityContext
}

/** Kayıt sorgusu ve komutların döndürdüğü tür: satırlı belgede satırlarıyla birlikte. */
export const detailType = (c: EntityContext) => `${c.pascal}${c.lines ? 'Detail' : ''}Dto`
/** Oluştur ve güncelle girdisi: satırlı belgede satırlarıyla birlikte. */
export const commandInput = (c: EntityContext) => `${c.pascal}${c.lines ? 'Document' : ''}Input`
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
export const relationTargets = (c: EntityContext): Relation[] => [
  ...new Map(relationFields(c).map((f) => [c.relations[f.name]!.key, c.relations[f.name]!])).values(),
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
