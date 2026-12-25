/**
 * Üretilmiş kaydın ve modül ayarlarının sonradan değişmesi: hangi değişiklik güvenlidir, eklenen kolon
 * dolu tabloya nasıl girer. Kolon silinmez ve türü değişmez; mevcut veri kaybolmaz.
 */
import { FieldSpecError, isTextual, sqlColumn, valueProblem, type Field } from './fields.ts'
import type { Machine } from './machine.ts'

/** Alan adı → mevcut kayıtlara yazılacak değer */
export type Backfill = Readonly<Record<string, string>>

const removed = (what: string, id: string) =>
  new FieldSpecError(`"${id}": ${what} sonradan kaldırılamaz ya da adı değiştirilemez (kayıtlı veri kullanıyor olabilir)`)

/** Metin alanı gizliye çevrilebilir: kolon aynıdır, duran değerler modül açılırken şifrelenir. Tersi yapılamaz. */
const becomesSecret = (old: Field, f: Field) => old.type === 'text' && f.type === 'secret'
export const sealedLater = (before: readonly Field[], after: readonly Field[]): Field[] =>
  after.filter((f) => before.some((old) => old.name === f.name && becomesSecret(old, f)))

/** Mevcut alanların değişikliğini denetler, yeni alanları döner. */
export function addedFields(before: readonly Field[], after: readonly Field[]): Field[] {
  for (const old of before) {
    const f = after.find((x) => x.name === old.name)
    if (!f) throw removed('alan', old.name)
    if (f.type !== old.type && !becomesSecret(old, f))
      throw new FieldSpecError(`"${f.name}": alan türü sonradan değiştirilemez (${old.type} → ${f.type}); yeni alan ekleyin`)
    if (old.type === 'secret' && f.format !== old.format)
      throw new FieldSpecError(`"${f.name}": gizli alanın biçimi sonradan değiştirilemez; yeni alan ekleyin`)
    if (f.target?.entity !== old.target?.entity || f.target?.module !== old.target?.module)
      throw new FieldSpecError(`"${f.name}": bağlı kayıt türü sonradan değiştirilemez; yeni alan ekleyin`)
    if (f.required !== old.required && !['text', 'textarea', 'bool', 'secret'].includes(f.type))
      throw new FieldSpecError(`"${f.name}": zorunluluk yalnızca metin alanlarında sonradan değiştirilebilir`)
    if (old.permission && f.permission !== old.permission)
      throw new FieldSpecError(`"${f.name}": alanın izni sonradan kaldırılamaz ya da değiştirilemez (değer izni olmayanlara açılır). Görmesi gereken rollere izni verin`)
    for (const o of old.options ?? [])
      if (!f.options?.some((x) => x.value === o.value)) throw removed('seçenek', `${f.name}: ${o.value}`)
  }
  return after.filter((f) => !before.some((x) => x.name === f.name))
}

export function checkMachineChange(before: Machine | undefined, after: Machine | undefined): void {
  if (!before) return
  if (!after) throw new FieldSpecError('durumlar sonradan tümüyle kaldırılamaz')
  for (const s of before.states) if (!after.states.some((x) => x.id === s.id)) throw removed('durum', s.id)
  for (const t of before.transitions) if (!after.transitions.some((x) => x.id === t.id)) throw removed('düğme', t.id)
}

const sqlText = (v: string) => `'${v.replace(/'/g, "''")}'`

/**
 * Dolu tabloya eklenecek kolonlar. Zorunlu alanda mevcut kayıtların değeri gerekir: verilen değer, yoksa
 * alanın varsayılanı. `references`: aynı modüldeki bağlı tablo.
 */
export function alterColumns(
  fields: readonly Field[],
  backfill: Backfill = {},
  references: (f: Field) => string | undefined = () => undefined
): Array<{ field: Field; sql: string }> {
  const unknown = Object.keys(backfill).find((name) => !fields.some((f) => f.name === name))
  if (unknown) throw new FieldSpecError(`"${unknown}": mevcut kayıtlara değer yalnızca yeni alanda verilir`)
  return fields.map((field) => {
    const { name, column, type, required } = field
    const given = backfill[name]?.trim() || undefined
    if (type === 'relation') {
      if (required || given)
        throw new FieldSpecError(`"${name}": sonradan eklenen kayıt bağlantısı isteğe bağlı olmalı; mevcut kayıtlarda boş kalır`)
      const table = references(field)
      return { field, sql: table ? `${sqlColumn(field)} REFERENCES ${table} (id)` : sqlColumn(field) }
    }
    if (type === 'code' || type === 'number' || type === 'secret') {
      if (given) throw new FieldSpecError(`"${name}": ${type} alanı mevcut kayıtlarda boş başlar`)
      return { field, sql: `${column} TEXT NOT NULL DEFAULT ''` }
    }
    const value = given ?? (required || type === 'bool' ? field.default : undefined)
    if (value !== undefined) {
      const problem = value === 'today' && type === 'date' ? 'YYYY-AA-GG' : valueProblem(field, value)
      if (problem) throw new FieldSpecError(`"${name}": mevcut kayıtların değeri "${value}" uygun değil (${problem})`)
    }
    if (type === 'bool') return { field, sql: `${column} INTEGER NOT NULL DEFAULT ${value === 'true' ? 1 : 0}` }
    if (isTextual(field)) return { field, sql: `${column} TEXT NOT NULL DEFAULT ${sqlText(value ?? '')}` }
    if (required && value === undefined)
      throw new FieldSpecError(`"${name}": zorunlu alan için mevcut kayıtlara yazılacak değeri verin`)
    const literal = value === undefined ? '' : ` DEFAULT ${type === 'int' ? value : sqlText(value)}`
    return { field, sql: `${sqlColumn(field)}${literal}` }
  })
}
