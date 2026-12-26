/**
 * Kayıt bağlantısı (`relation`) hedefinin çözümü. Uygulama başlatılmaz: hedefin liste ve kayıt
 * sorguları ile etiket alanları contracts/ dosyalarından (contracts.ts), aynı modüldeki tablosu tablo
 * tiplerinden okunur.
 *
 * - Aynı modül: varlık tablodan denetlenir, migration'a REFERENCES yazılır (bağlı kayıt silinemez).
 * - Başka modül: yalnızca contracts sorgularıyla okunur; tabloya dokunulmaz, foreign key kurulmaz.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { leavesOf, readContracts, type Contracts, type Leaf, type MessageContract, type Shape } from './contracts.ts'
import { keyField, titleField, type Field, type RelationTarget } from './fields.ts'
import { camel, KEBAB, kebab, pascal, plural } from './naming.ts'
import { PlanError } from './plan.ts'

export interface Relation {
  /** Aynı hedefe giden alanlar aynı anahtarı paylaşır: warehouse, contacts.partner */
  readonly key: string
  /** Başka modülse kimliği */
  readonly module?: string
  /** contracts'taki liste sorgusu: ListWarehouses */
  readonly listQuery: string
  /** Kayıt sorgusu: GetPartner. Başka modülde varlık denetimidir ve zorunludur. */
  readonly getQuery?: string
  /** Kayıt sorgusunun girdi adı; verilmezse id (ürün varyantında variantId) */
  readonly getKey?: string
  /** Kayıt sorgusundan okunabilen tek değerli alanlar (lookups) */
  readonly readable: readonly Leaf[]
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
  /** Kaydı tanıtan alan (design.ts) */
  readonly title?: Field | undefined
}

const membersOf = (q: MessageContract) => (q.input.kind === 'object' ? q.input.members : [])

/** Liste sorgusu: önce ada, bulunamazsa döndürdüğü türe göre (özel çoğul adlar için kayıt sorgusuyla eşleşir). */
function findList(contracts: Contracts, entity: string): MessageContract | undefined {
  const lists = contracts.queries.filter((x) => x.const.startsWith('List') && x.output.kind === 'array')
  const byName = lists.find((x) => x.const === `List${pascal(plural(entity))}`)
  if (byName) return byName
  const own = contracts.queries.find((x) => x.const === `Get${pascal(entity)}`)
  // Satırlı belgenin kaydı satırlarıyla, listesi satırsız döner.
  const out = own?.output
  const listed = JSON.stringify(out?.kind === 'object' ? { ...out, members: out.members.filter((m) => m.name !== 'lines') } : out)
  const same = own ? lists.filter((x) => x.output.kind === 'array' && JSON.stringify(x.output.item) === listed) : []
  return same.length === 1 ? same[0] : undefined
}

/**
 * Kaydı kimliğiyle getiren sorgu: Get<Kayıt> { id }. Yoksa adı böyle başlayan { id } sorgusu
 * (product → GetProductTemplate) ya da { <kayıt>Id } alan sorgu (variant → GetProduct).
 */
function findGet(contracts: Contracts, entity: string): { query: MessageContract; key: string } | undefined {
  const name = `Get${pascal(entity)}`
  const found = contracts.queries.flatMap((query) => {
    const [key, ...rest] = membersOf(query)
    if (!query.const.startsWith('Get') || !key || rest.length || key.optional || key.shape.kind !== 'string') return []
    return (key.name === 'id' && query.const.startsWith(name)) || key.name === `${camel(entity)}Id`
      ? [{ query, key: key.name }]
      : []
  })
  return (
    found.find((x) => x.query.const === name && x.key === 'id') ??
    found.sort((x, y) => x.query.const.length - y.query.const.length || x.query.const.localeCompare(y.query.const))[0]
  )
}

const listedText = (list: MessageContract): string[] =>
  list.output.kind === 'array' && list.output.item.kind === 'object'
    ? list.output.item.members.filter((m) => m.shape.kind === 'string' && !m.optional && !m.nullable).map((m) => m.name)
    : []

const HIDDEN = new Set(['id', 'companyId', 'version', 'createdAt', 'updatedAt'])
const readableOf = (get: MessageContract | undefined): Leaf[] =>
  get ? leavesOf(get.output, { arrays: false }).filter((l) => l.shape.kind !== 'unknown' && !HIDDEN.has(l.path)) : []

const KEYS = ['code', 'number']
const NAMES = ['name', 'displayName', 'title', 'legalName']
const NOT_LABEL = new Set(['id', 'companyId', 'createdAt', 'updatedAt'])

function labelFields(fields: readonly string[]): string[] {
  const picked = [KEYS, NAMES].flatMap((names) => names.find((n) => fields.includes(n)) ?? [])
  return picked.length ? picked : fields.filter((f) => !NOT_LABEL.has(f)).slice(0, 1)
}

/** Yalnız numarası olan belgeye cari gibi bir ad eklenir: taslak faturanın numarası boştur. */
function foreignLabels(fields: readonly string[]): string[] {
  const labels = labelFields(fields)
  const name = labels.length === 1 && KEYS.includes(labels[0]!) && fields.find((f) => /[a-z]Name$/.test(f))
  return name ? [...labels, name] : labels
}

/** Builder kaydında başlık alanı seçilmişse etiket odur; kod ya da numara önünde kalır. */
function withTitle(moduleDir: string, entity: string, labels: readonly string[], listed: readonly string[]): string[] {
  const path = join(moduleDir, `builder/${entity}.json`)
  const title = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { title?: string }).title : undefined
  if (!title || !listed.includes(title)) return [...labels]
  return [...new Set([...labels.filter((l) => KEYS.includes(l)), title])]
}

/** Kaydın liste sorgusu, döndürdüğü satırın biçimi ve kaydı tanıtan alanlar (tasarlanan sayfaların kaynağı). */
export function listContract(moduleDir: string, entity: string, foreign: boolean): { readonly const: string; readonly name: string; readonly item: Shape; readonly labels: readonly string[] } {
  const list = findList(readContracts(moduleDir), entity)
  if (list?.output.kind !== 'array') throw new PlanError(`"${entity}": contracts içinde liste sorgusu bulunamadı.`)
  return { const: list.const, name: list.name, item: list.output.item, labels: withTitle(moduleDir, entity, (foreign ? foreignLabels : labelFields)(listedText(list)), listedText(list)) }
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
    const labels = [...new Set([keyField(self.fields), self.title ?? titleField(self.fields)].flatMap((f) => f?.name ?? []))]
    if (!labels.length) throw new PlanError(`"${self.name}": kendine bağlantı için bir text ya da code alanı gerekli.`)
    return { key: self.name, listQuery: self.listQuery, tableProp: self.tableProp, table: self.table, labels, readable: [] }
  }
  const key = foreign ? `${foreign}.${target.entity}` : target.entity
  const dir = join(o.addonsDir, foreign ?? o.moduleId)
  if (!existsSync(join(dir, 'module.json'))) throw new PlanError(`"${key}": ${foreign} modülü bulunamadı.`)
  const contracts = readContracts(dir)
  const list = findList(contracts, target.entity)
  if (!list)
    throw new PlanError(
      `"${key}": contracts içinde liste sorgusu bulunamadı (List${pascal(plural(target.entity))} ya da ${pascal(target.entity)}Dto[] döndüren bir sorgu).`
    )
  const labels = withTitle(dir, target.entity, (foreign ? foreignLabels : labelFields)(listedText(list)), listedText(list))
  const get = findGet(contracts, target.entity)
  if (!labels.length) throw new PlanError(`"${key}": ${list.const} sonucunda etiket olacak metin alanı bulunamadı.`)
  if (foreign) {
    if (!get)
      throw new PlanError(`"${key}": contracts içinde { id } ile çalışan Get${pascal(target.entity)} sorgusu yok.`)
    return {
      key,
      module: foreign,
      listQuery: list.const,
      getQuery: get.query.const,
      ...(get.key === 'id' ? {} : { getKey: get.key }),
      labels,
      readable: readableOf(get.query),
    }
  }
  const row = `${pascal(target.entity)}Row`
  const tableProp = new RegExp(`\\b(\\w+)\\s*:\\s*ScopedTable<${row}>`).exec(
    readFileSync(join(dir, o.tableTypes), 'utf8')
  )?.[1]
  const table = new RegExp(`\\.table<${row}>\\(\\s*['"](\\w+)['"]`).exec(
    readFileSync(join(dir, 'infrastructure/tables.ts'), 'utf8')
  )?.[1]
  if (!tableProp || !table) throw new PlanError(`"${key}": ${row} tablosu modülün tablo dosyalarında bulunamadı.`)
  return {
    key,
    listQuery: list.const,
    ...(get ? { getQuery: get.query.const, ...(get.key === 'id' ? {} : { getKey: get.key }) } : {}),
    tableProp,
    table,
    labels,
    readable: readableOf(get?.query),
  }
}

export interface RelationChoice {
  /** warehouse ya da contacts.partner */
  readonly target: string
  readonly module: string
  /** Doluysa bağlantı kurulamaz; nedeni */
  readonly blocked?: string
  /** Bağlı kayıttan okunabilen alanlar (lookups): taxNumber */
  readonly fields: readonly string[]
  /** Bunların evet/hayır olanları (requiredBy) */
  readonly flags: readonly string[]
}

/** Kayıt bağlantısı kurulabilecek kayıt türleri: liste sorgusu, başka modülde ayrıca { id } sorgusu olanlar. */
export function listRelationTargets(o: { readonly addonsDir: string; readonly moduleId: string }): RelationChoice[] {
  const out: RelationChoice[] = []
  for (const module of readdirSync(o.addonsDir).sort()) {
    if (!existsSync(join(o.addonsDir, module, 'module.json'))) continue
    const contracts = readContracts(join(o.addonsDir, module))
    const entities = new Set(
      contracts.queries.flatMap((x) => {
        const [key, ...rest] = membersOf(x)
        if (!x.const.startsWith('Get') || !key || rest.length || key.optional) return []
        if (key.name !== 'id') return key.name.endsWith('Id') ? [kebab(key.name.slice(0, -2))] : []
        // GetProductTemplate hem product-template hem product olabilir; liste sorgusu olan kalır.
        const words = kebab(x.const.slice(3)).split('-')
        return words.map((_w, i) => words.slice(0, i + 1).join('-'))
      })
    )
    for (const entity of [...entities].sort()) {
      const list = KEBAB.test(entity) ? findList(contracts, entity) : undefined
      const get = findGet(contracts, entity)
      if (list && get && labelFields(listedText(list)).length) {
        const readable = readableOf(get.query)
        out.push({
          target: module === o.moduleId ? entity : `${module}.${entity}`,
          module,
          fields: readable.map((l) => l.path),
          flags: readable.filter((l) => l.shape.kind === 'boolean').map((l) => l.path),
        })
      }
    }
  }
  return out
}
