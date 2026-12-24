/**
 * Kayıt bağlantısı (`relation`) hedefinin çözümü. Uygulama başlatılmaz: hedefin liste ve kayıt
 * sorguları ile etiket alanları contracts/ dosyalarından, aynı modüldeki tablosu tablo tiplerinden okunur.
 *
 * - Aynı modül: varlık tablodan denetlenir, migration'a REFERENCES yazılır (bağlı kayıt silinemez).
 * - Başka modül: yalnızca contracts sorgularıyla okunur; tabloya dokunulmaz, foreign key kurulmaz.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { keyField, titleField, type Field, type RelationTarget } from './fields.ts'
import { KEBAB, pascal, plural } from './naming.ts'
import { PlanError } from './plan.ts'

export interface Relation {
  /** Aynı hedefe giden alanlar aynı anahtarı paylaşır: warehouse, contacts.partner */
  readonly key: string
  /** Başka modülse kimliği */
  readonly module?: string
  /** contracts'taki liste sorgusu: ListWarehouses */
  readonly listQuery: string
  /** Başka modülün kayıt sorgusu (varlık denetimi): GetPartner */
  readonly getQuery?: string
  /** Aynı modülde tablo özelliği (warehouses) ve SQL tablosu; kaydın kendisine bağlantıda da dolu */
  readonly tableProp?: string
  readonly table?: string
  /** Listede ve formda görünen DTO alanları: ['code', 'name'] */
  readonly labels: readonly string[]
}

/** Üretilmekte olan kayıt: kendine bağlantı (üst kategori gibi) dosyalar yazılmadan çözülür. */
export interface SelfEntity {
  readonly name: string
  readonly listQuery: string
  readonly tableProp: string
  readonly table: string
  readonly fields: readonly Field[]
}

const readTree = (dir: string): string =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((f) => f.endsWith('.ts'))
        .sort()
        .map((f) => readFileSync(join(dir, f), 'utf8'))
        .join('\n')
    : ''

/** Liste sorgusu: önce ada, bulunamazsa döndürdüğü kayda göre (özel çoğul adlar için). */
function findList(contracts: string, entity: string): { name: string; dto: string } | undefined {
  const all = [...contracts.matchAll(/export const (List\w+)\s*=\s*defineQuery<([\s\S]*?)>\(\s*['"]/g)].flatMap((m) => {
    const dto = /(?:\b(\w+)\[\]|\bReadonlyArray<(\w+)>|\bArray<(\w+)>)\s*,?\s*$/.exec(m[2]!)
    return dto ? [{ name: m[1]!, dto: (dto[1] ?? dto[2] ?? dto[3])! }] : []
  })
  const byName = all.find((l) => l.name === `List${pascal(plural(entity))}`)
  if (byName) return byName
  const byDto = all.filter((l) => l.dto === `${pascal(entity)}Dto`)
  return byDto.length === 1 ? byDto[0] : undefined
}

/** Arayüzün düz `string` alanları (extends zinciriyle). */
function stringFields(contracts: string, name: string, seen = new Set<string>()): string[] {
  if (seen.has(name)) return []
  seen.add(name)
  const m = new RegExp(`export interface ${name}(?:\\s+extends\\s+([^{]+))?\\s*\\{([\\s\\S]*?)\\n\\}`).exec(contracts)
  if (!m) return []
  const parents = (m[1] ?? '').split(',').map((s) => s.trim())
  return [
    ...parents.filter(Boolean).flatMap((p) => stringFields(contracts, p, seen)),
    ...[...m[2]!.matchAll(/^\s*(?:readonly\s+)?(\w+):\s*string\s*;?\s*$/gm)].map((f) => f[1]!),
  ]
}

const KEYS = ['code', 'number']
const NAMES = ['name', 'displayName', 'title', 'legalName']
const NOT_LABEL = new Set(['id', 'companyId', 'createdAt', 'updatedAt'])

function labelFields(fields: readonly string[]): string[] {
  const picked = [KEYS, NAMES].flatMap((names) => names.find((n) => fields.includes(n)) ?? [])
  return picked.length ? picked : fields.filter((f) => !NOT_LABEL.has(f)).slice(0, 1)
}

export function resolveRelation(o: {
  readonly target: RelationTarget
  readonly moduleId: string
  /** addons kökü */
  readonly addonsDir: string
  /** application/ içindeki tablo tipleri dosyası (modüle göreli) */
  readonly tableTypes: string
  readonly self: SelfEntity
}): Relation {
  const { target, self } = o
  const foreign = target.module && target.module !== o.moduleId ? target.module : undefined
  if (!foreign && target.entity === self.name) {
    const labels = [...new Set([keyField(self.fields), titleField(self.fields)].flatMap((f) => f?.name ?? []))]
    if (!labels.length) throw new PlanError(`"${self.name}": kendine bağlantı için bir text ya da code alanı gerekli.`)
    return { key: self.name, listQuery: self.listQuery, tableProp: self.tableProp, table: self.table, labels }
  }
  const key = foreign ? `${foreign}.${target.entity}` : target.entity
  const dir = join(o.addonsDir, foreign ?? o.moduleId)
  if (!existsSync(join(dir, 'module.json'))) throw new PlanError(`"${key}": ${foreign} modülü bulunamadı.`)
  const contracts = readTree(join(dir, 'contracts'))
  const list = findList(contracts, target.entity)
  if (!list)
    throw new PlanError(
      `"${key}": contracts içinde liste sorgusu bulunamadı (List${pascal(plural(target.entity))} ya da ${pascal(target.entity)}Dto[] döndüren bir sorgu).`
    )
  const labels = labelFields(stringFields(contracts, list.dto))
  if (!labels.length) throw new PlanError(`"${key}": ${list.dto} içinde etiket olacak metin alanı bulunamadı.`)
  if (foreign) {
    const getQuery = `Get${pascal(target.entity)}`
    if (
      !new RegExp(`export const ${getQuery}\\s*=\\s*defineQuery<\\s*\\{\\s*readonly id: string;?\\s*\\}`).test(
        contracts
      )
    )
      throw new PlanError(`"${key}": contracts içinde { id } ile çalışan ${getQuery} sorgusu yok.`)
    return { key, module: foreign, listQuery: list.name, getQuery, labels }
  }
  const row = `${pascal(target.entity)}Row`
  const tableProp = new RegExp(`\\b(\\w+)\\s*:\\s*ScopedTable<${row}>`).exec(
    readFileSync(join(dir, o.tableTypes), 'utf8')
  )?.[1]
  const table = new RegExp(`\\.table<${row}>\\(\\s*['"](\\w+)['"]`).exec(
    readFileSync(join(dir, 'infrastructure/tables.ts'), 'utf8')
  )?.[1]
  if (!tableProp || !table) throw new PlanError(`"${key}": ${row} tablosu modülün tablo dosyalarında bulunamadı.`)
  return { key, listQuery: list.name, tableProp, table, labels }
}

export interface RelationChoice {
  /** warehouse ya da contacts.partner */
  readonly target: string
  readonly module: string
  /** Doluysa bağlantı kurulamaz; nedeni */
  readonly blocked?: string
}

/** Kayıt bağlantısı kurulabilecek kayıt türleri: liste sorgusu, başka modülde ayrıca { id } sorgusu olanlar. */
export function listRelationTargets(o: { readonly addonsDir: string; readonly moduleId: string }): RelationChoice[] {
  const out: RelationChoice[] = []
  for (const module of readdirSync(o.addonsDir).sort()) {
    if (!existsSync(join(o.addonsDir, module, 'module.json'))) continue
    const contracts = readTree(join(o.addonsDir, module, 'contracts'))
    const entities = new Set(
      [...contracts.matchAll(/export const Get(\w+)\s*=\s*defineQuery<\s*\{\s*readonly id: string;?\s*\}/g)].map((m) =>
        m[1]!.replace(/[A-Z]/g, (ch, i: number) => `${i ? '-' : ''}${ch.toLowerCase()}`)
      )
    )
    for (const entity of [...entities].sort()) {
      const list = KEBAB.test(entity) ? findList(contracts, entity) : undefined
      if (list && labelFields(stringFields(contracts, list.dto)).length)
        out.push({ target: module === o.moduleId ? entity : `${module}.${entity}`, module })
    }
  }
  return out
}
