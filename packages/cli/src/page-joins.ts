/** Sayfanın birleşik kaynakları (ADR-0060): bağlantıları denetler ve bloklara sıradan kaynak gibi görünen alan listesini kurar. */
import type { PageField, PageJoin, PageLink, PageSource } from '@atlas/sdk'
import { checkLabel } from './fields.ts'
import { KEBAB } from './naming.ts'
import { PlanError } from './plan.ts'

export interface LinkInput extends PageLink {
  /** Bağlı alanların önündeki ad; verilmezse kaynağın adı */
  readonly label?: string
}
export interface JoinInput {
  readonly id: string
  readonly label: string
  /** Ana kaydın kaynağı */
  readonly from: string
  readonly links: readonly LinkInput[]
}
/** Sayfanın okuyabileceği tablo (pages.ts SourceChoice) */
export interface JoinChoice extends PageSource {
  readonly id: string
}
export interface JoinedSource extends PageSource {
  readonly id: string
  readonly join: PageJoin
}

export const MAX_LINKS = 6
/** Eşleştirilebilen alanlar; tarih ve sayı biçim farkıyla yanlış eşleşir. */
const KEYS: ReadonlyArray<PageField['kind']> = ['text', 'ref']

export function joinedSources(joins: readonly JoinInput[], choices: readonly JoinChoice[]): JoinedSource[] {
  const ids = new Set<string>()
  return joins.map((j, i) => {
    const at = `joins[${i}]`
    if (!KEBAB.test(j.id) || j.id.length > 40) throw new PlanError(`${at}.id: "${j.id}" küçük harf, rakam ve tire olmalı (örnek: siparis-cari)`)
    if (ids.has(j.id) || choices.some((s) => s.id === j.id)) throw new PlanError(`${at}.id: "${j.id}" adında başka bir kaynak var`)
    ids.add(j.id)
    if (!j.label.trim()) throw new PlanError(`${at}: sorgunun adı boş olamaz`)
    checkLabel(`${at}.label`, j.label)
    if (j.links.length > MAX_LINKS) throw new PlanError(`${at}: en çok ${MAX_LINKS} tablo bağlanabilir`)
    const sourceOf = (id: string): JoinChoice => {
      const found = choices.find((s) => s.id === id)
      if (!found) throw new PlanError(`${at}: "${id}" tablosu yok ya da bu modülden okunamaz (kullanılabilen: ${choices.map((s) => s.id).join(', ') || 'yok'})`)
      return found
    }
    const main = sourceOf(j.from)
    const fields: PageField[] = [...main.fields]
    /** Bağlanabilen alanlar: kayıtların kimlikleri ve eşleştirilebilen alanlar */
    const keys = new Set(['id', ...main.fields.filter((f) => KEYS.includes(f.kind)).map((f) => f.name)])
    const names = new Set(main.fields.map((f) => f.name.split('.')[0]))
    const links = j.links.map((l, k): PageLink => {
      const here = `${at}.links[${k}]`
      const other = sourceOf(l.source)
      checkLabel(`${here}.label`, l.label)
      if (!KEBAB.test(l.as) || l.as.length > 60 || l.as === 'id') throw new PlanError(`${here}.as: "${l.as}" küçük harf, rakam ve tire olmalı`)
      if (names.has(l.as)) throw new PlanError(`${here}.as: "${l.as}" adı bu sorguda zaten var`)
      if (!keys.has(l.from)) throw new PlanError(`${here}.from: "${l.from}" bağlantı alanı olamaz (${[...keys].join(', ')})`)
      const own = ['id', ...other.fields.filter((f) => KEYS.includes(f.kind)).map((f) => f.name)]
      if (!own.includes(l.to)) throw new PlanError(`${here}.to: "${l.to}" bağlantı alanı olamaz (${own.join(', ')})`)
      names.add(l.as)
      for (const name of own) keys.add(`${l.as}.${name}`)
      const label = l.label?.trim() || shortLabel(other)
      fields.push(...other.fields.map((f) => ({ ...f, name: `${l.as}.${f.name}`, label: `${label}: ${f.label}` })))
      return { as: l.as, source: l.source, from: l.from, to: l.to, ...(l.required ? { required: true } : {}) }
    })
    return { id: j.id, label: j.label.trim(), labels: main.labels, ...(main.href ? { href: main.href } : {}), fields, join: { from: j.from, links } }
  })
}

/** Başka modülün kaynağı "Cariler: Cariler" diye adlanır; alanın önünde yalnızca kaydın adı durur. */
export const shortLabel = (s: Pick<JoinChoice, 'label'>): string => s.label.slice(s.label.indexOf(': ') + 1).trim()
