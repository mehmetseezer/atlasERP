/**
 * Kaydın ekran tasarımı ve benzersizlik kuralları: başlık alanı, listenin sütunları ve sırası, birlikte benzersiz
 * alanlar, kopyalama düğmesi. Her bölüm isteğe bağlıdır; verilmeyen bölüm üretilen dosyaları değiştirmez.
 */
import { FieldSpecError, openFields, refuseGuarded, titleField, type Field } from './fields.ts'
import type { Machine } from './machine.ts'

export interface UniqueInput {
  readonly fields: readonly string[]
}
export interface ListInput {
  /** Listede görünen alanlar, sırasıyla; verilmezse uzun metin dışındaki ilk altı alan */
  readonly columns?: readonly string[]
  readonly sort?: { readonly field: string; readonly desc?: boolean }
}
export interface DesignInput {
  /** Kaydı ekranda, bildirimde ve seçim listelerinde tanıtan alan */
  readonly title?: string
  /** Bu alanlar birlikte aynı olan ikinci kayıt açılmaz; biri boşsa denetlenmez */
  readonly unique?: readonly UniqueInput[]
  readonly list?: ListInput
  /** Kayıtta "Kopyala" düğmesi */
  readonly copy?: boolean
}

export interface Design {
  readonly title?: Field
  readonly unique: ReadonlyArray<readonly Field[]>
  readonly columns?: readonly Field[]
  readonly sort?: { readonly column: string; readonly desc: boolean }
  readonly copy: boolean
}
export const NO_DESIGN: Design = { unique: [], copy: false }

const LIST_SIZE = 6
const MAX_COLUMNS = 10
const MAX_UNIQUE = 4
/** Tutar ve ondalık metin olarak saklanır: sıralama ve eşitlik sayı gibi çalışmaz. */
const TEXT_NUMBERS = ['decimal', 'money']
/** Alan olmayan ama sıralanabilen kolonlar */
const SYSTEM_SORT: Readonly<Record<string, string>> = { createdAt: 'created_at', updatedAt: 'updated_at' }

export function resolveDesign(d: DesignInput, t: { readonly fields: readonly Field[]; readonly machine?: Machine | undefined }): Design {
  const pick = (at: string, name: string): Field => {
    const f = t.fields.find((x) => x.name === name)
    if (!f) throw new FieldSpecError(`${at}: "${name}" alanı yok`)
    return f
  }
  const distinct = (at: string, names: readonly string[]) => {
    const twice = names.find((n, i) => names.indexOf(n) !== i)
    if (twice) throw new FieldSpecError(`${at}: "${twice}" iki kez eklenmiş`)
  }

  const title = d.title ? pick('başlık alanı', d.title) : undefined
  if (title) {
    refuseGuarded('başlık alanı', title)
    if (!['text', 'code', 'number'].includes(title.type)) throw new FieldSpecError(`başlık alanı: "${title.name}" metin, kod ya da belge numarası olmalı`)
    if (title.showWhen) throw new FieldSpecError(`başlık alanı: koşullu "${title.name}" alanı her kayıtta dolu olmaz`)
  }

  const unique = (d.unique ?? []).map(({ fields: names }) => {
    const at = `birlikte benzersiz (${names.join(', ')})`
    if (!names.length || names.length > MAX_UNIQUE) throw new FieldSpecError(`${at}: 1 ile ${MAX_UNIQUE} arasında alan seçin`)
    distinct(at, names)
    return names.map((name) => {
      const f = pick(at, name)
      refuseGuarded(at, f)
      if (f.type === 'code' || f.type === 'number') throw new FieldSpecError(`${at}: "${name}" zaten tek başına benzersiz`)
      if (f.type === 'textarea' || f.type === 'bool' || TEXT_NUMBERS.includes(f.type)) throw new FieldSpecError(`${at}: ${f.type} alanı (${name}) kullanılamaz`)
      if (f.readOnly) throw new FieldSpecError(`${at}: salt okunur "${name}" alanını kullanıcı düzeltemez`)
      if (t.machine?.transitions.some((x) => x.ask?.some((a) => a.field === name))) throw new FieldSpecError(`${at}: "${name}" bir düğmeyle değişiyor`)
      return f
    })
  })
  const keys = unique.map((fields) => fields.map((f) => f.column).sort().join('+'))
  distinct('birlikte benzersiz', keys)

  const names = d.list?.columns ?? []
  distinct('liste sütunları', names)
  if (names.length > MAX_COLUMNS) throw new FieldSpecError(`liste sütunları: en çok ${MAX_COLUMNS} alan seçin`)
  const columns = names.map((name) => {
    const f = pick('liste sütunları', name)
    if (f.type === 'textarea') throw new FieldSpecError(`liste sütunları: uzun metin (${name}) listede gösterilmez`)
    return f
  })
  if (columns.length && !openFields(columns).length) throw new FieldSpecError('liste sütunları: izne bağlı olmayan en az bir alan seçin (kaydı açan bağlantı)')

  const by = d.list?.sort
  let sort: Design['sort']
  if (by) {
    const f = SYSTEM_SORT[by.field] ? undefined : pick('liste sırası', by.field)
    if (f) {
      refuseGuarded('liste sırası', f)
      if (['textarea', 'relation', 'select', ...TEXT_NUMBERS].includes(f.type))
        throw new FieldSpecError(`liste sırası: ${f.type} alanına (${f.name}) göre sıralanmaz; metin, kod, numara, tam sayı, tarih ya da evet/hayır seçin`)
    }
    sort = { column: f?.column ?? SYSTEM_SORT[by.field]!, desc: by.desc === true }
  }
  return { ...(title ? { title } : {}), unique, ...(columns.length ? { columns } : {}), ...(sort ? { sort } : {}), copy: d.copy === true }
}

export const designInput = (d: DesignInput): DesignInput => ({
  ...(d.title ? { title: d.title } : {}),
  ...(d.unique?.length ? { unique: d.unique } : {}),
  ...(d.list?.columns?.length || d.list?.sort
    ? { list: { ...(d.list.columns?.length ? { columns: d.list.columns } : {}), ...(d.list.sort ? { sort: d.list.sort } : {}) } }
    : {}),
  ...(d.copy ? { copy: true } : {}),
})

interface Designed {
  readonly fields: readonly Field[]
  readonly design: Design
}
/** Kaydın başlığı: seçilen alan, yoksa adından ve türünden bulunan */
export const titleOf = (c: Designed): Field | undefined => c.design.title ?? titleField(c.fields)
/** Listede sütunu olan alanlar */
export const listedFields = (c: Designed): readonly Field[] => c.design.columns ?? c.fields.filter((f) => f.type !== 'textarea').slice(0, LIST_SIZE)
