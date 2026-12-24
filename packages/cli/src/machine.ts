/**
 * Durum makinesi tanımı (Modül Kitapçığı 02 · Module builder ve kural 6): kimlik bandındaki süreç
 * adımları ve işlem bölmesindeki "Süreç" düğmeleri bu tanımdan üretilir, elle yazılmaz.
 *
 *   --states      "draft=Taslak,active=Etkin,closed=Kapalı"            ilk durum başlangıçtır
 *   --transitions "activate=Etkinleştir:draft>active,close=Kapat:draft|active>closed"
 *
 * Etiketten sonra `@Grup` düğmeyi işlem bölmesinde başka başlığa taşır: "approve=Onayla@Onay:draft>approved".
 */
import { FieldSpecError } from './fields.ts'

export interface MachineState {
  readonly id: string
  readonly label: string
}

export interface MachineTransition {
  /** kebab: activate, mark-lost */
  readonly id: string
  readonly label: string
  readonly from: readonly string[]
  readonly to: string
  /** İşlem bölmesi grubu; verilmezse "Süreç" */
  readonly group?: string
}

export interface Machine {
  readonly initial: string
  readonly states: readonly MachineState[]
  readonly transitions: readonly MachineTransition[]
}

const STATE = /^[a-z][a-z0-9_]*$/
const TRANSITION = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
/** CRUD eylemleriyle çakışan geçiş adları (izin ve rota adları ayrışsın). */
const RESERVED = new Set(['read', 'create', 'update', 'delete', 'new', 'show', 'index', 'store', 'destroy'])

const items = (spec: string) =>
  spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export function parseMachine(states: string, transitions: string): Machine {
  const st: MachineState[] = []
  for (const raw of items(states)) {
    const [id = '', label] = raw.split('=', 2).map((s) => s.trim())
    if (!STATE.test(id)) throw new FieldSpecError(`"${id}": durum adı küçük harf, rakam ve _ olmalı (örnek: draft)`)
    if (st.some((s) => s.id === id)) throw new FieldSpecError(`"${id}": durum iki kez tanımlanmış`)
    if (id.length > 30) throw new FieldSpecError(`"${id}": durum adı en çok 30 karakter`)
    st.push({ id, label: label || id })
  }
  if (st.length < 2) throw new FieldSpecError('en az iki durum gerekli (--states "draft=Taslak,done=Tamamlandı")')
  const known = new Set(st.map((s) => s.id))
  const tr: MachineTransition[] = []
  for (const raw of items(transitions)) {
    const m = /^([^=:]+)(?:=([^:]+))?:([^>]+)>(.+)$/.exec(raw)
    if (!m) throw new FieldSpecError(`"${raw}": ad[=Etiket[@Grup]]:kaynak|kaynak>hedef biçiminde olmalı`)
    const id = m[1]!.trim()
    const [text = '', group] = (m[2] ?? '').split('@', 2).map((s) => s.trim())
    const label = text || id
    const from = m[3]!.split('|').map((s) => s.trim())
    const to = m[4]!.trim()
    if (!TRANSITION.test(id)) throw new FieldSpecError(`"${id}": geçiş adı küçük harf ve tire olmalı (örnek: activate)`)
    if (RESERVED.has(id)) throw new FieldSpecError(`"${id}": bu ad kayıt işlemleri için ayrılmış`)
    if (tr.some((t) => t.id === id)) throw new FieldSpecError(`"${id}": geçiş iki kez tanımlanmış`)
    for (const s of [...from, to]) if (!known.has(s)) throw new FieldSpecError(`"${raw}": bilinmeyen durum "${s}"`)
    if (from.includes(to)) throw new FieldSpecError(`"${raw}": geçiş aynı duruma dönemez`)
    tr.push({ id, label, from, to, ...(group ? { group } : {}) })
  }
  if (!tr.length) throw new FieldSpecError('en az bir geçiş gerekli (--transitions "done=Tamamla:draft>done")')
  const reachable = new Set([st[0]!.id])
  for (let changed = true; changed;) {
    changed = false
    for (const t of tr)
      if (!reachable.has(t.to) && t.from.some((f) => reachable.has(f))) {
        reachable.add(t.to)
        changed = true
      }
  }
  const orphan = st.find((s) => !reachable.has(s.id))
  if (orphan) throw new FieldSpecError(`"${orphan.id}" durumuna başlangıçtan hiçbir geçiş ulaşmıyor`)
  return { initial: st[0]!.id, states: st, transitions: tr }
}
