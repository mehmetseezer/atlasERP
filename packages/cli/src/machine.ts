/**
 * Durum makinesi tanımı (Modül Kitapçığı 02 · Module builder ve kural 6): kimlik bandındaki süreç
 * adımları ve işlem bölmesindeki "Süreç" düğmeleri bu tanımdan üretilir, elle yazılmaz.
 *
 *   --states      "draft=Taslak,active=Etkin,closed=Kapalı"            ilk durum başlangıçtır
 *   --transitions "activate=Etkinleştir:draft>active,close=Kapat:draft|active>closed"
 *
 * Satırlı belgede sondaki `!`, geçiş için belgenin tam olmasını ister (en az bir satır): "post=İşle:draft>posted!".
 * Etiketten sonra `@Grup` düğmeyi işlem bölmesinde başka başlığa taşır: "approve=Onayla@Onay:draft>approved".
 */
import { STATE_TONES, type StateTone } from '@atlas/sdk'
import { checkLabel, FieldSpecError } from './fields.ts'

/** Onay beklerken kaydın durumu (Modül Kitapçığı 03 · durum adları); onaya giden düğme varsa kendiliğinden eklenir. */
export const APPROVAL_PENDING = 'pending_approval'

/** Düğmenin çalışma koşulu */
export interface ConditionInput {
  readonly field: string
  readonly op: string
  /** Aynı kaydın karşılaştırılan alanı */
  readonly other?: string
  /** Sabit değer; tarihte `today`, evet/hayır alanında `true` ya da `false` */
  readonly value?: string
  /** Kural sağlanmazsa gösterilen açıklama; verilmezse alan adlarından kurulur */
  readonly message?: string
}

export interface MachineState {
  readonly id: string
  readonly label: string
  /** Kayıt bu durumdayken de düzenlenir; ilk durum her zaman düzenlenir. */
  readonly editable?: boolean
  /** Rozet rengi; verilmezse nötr */
  readonly tone?: StateTone
  /** Yan durum (iptal, ret, beklemede): kayıt orada değilse süreç adımlarında görünmez */
  readonly aside?: boolean
}

/** Tutar kuralı için kaydın alanı ya da toplamı */
export interface ApprovalInput {
  readonly amount?: string
  readonly currency?: string
}
/**
 * Komut girdisi: hedef yol → değer. `$alan` kaydın alanı, `$id` kaydın kimliği, `$today` bugün,
 * `$line.alan` satırın alanı (hedef yol `lines[].qty` gibi bir liste içindeyse); öbür metinler sabittir.
 */
export interface CallInput {
  readonly command: string
  readonly input: Readonly<Record<string, string>>
  /** Oluşan kaydın kimliğinin yazılacağı alan */
  readonly result?: string
  /** Sonuç alanı doluysa komut çalışmaz: var olan kayıt kullanılır */
  readonly once?: boolean
}

/** Düğmeye basınca iletişim kutusunda sorulan alan; değeri durumla birlikte kayda yazılır */
export interface AskInput {
  readonly field: string
  readonly required?: boolean
}

export interface MachineTransition {
  /** kebab: activate, mark-lost */
  readonly id: string
  readonly label: string
  readonly from: readonly string[]
  readonly to: string
  /** İşlem bölmesi grubu; verilmezse "Süreç" */
  readonly group?: string
  /** Satırlı belge: geçişten önce domain/<kayıt>.ts denetimi çalışır (en az bir satır) */
  readonly requireLines?: boolean
  /** Düğme çalışmadan önce dolu olması gereken alanlar */
  readonly requireFields?: readonly string[]
  readonly ask?: readonly AskInput[]
  /** Listede seçilen kayıtlarda da çalışır (ADR-0023) */
  readonly bulk?: boolean
  /** Eşleşen onay kuralı varsa kayıt önce onaya gider (base onay motoru) */
  readonly approval?: ApprovalInput
  /** Düğmenin çalışma koşulları ve kayda yazdığı değerler (rules.ts) */
  readonly when?: readonly ConditionInput[]
  readonly set?: Readonly<Record<string, string>>
  /** Düğme başka modülün komutunu da çalıştırır (access.ts) */
  readonly call?: CallInput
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

/** Tanımı denetler; komut satırı ve tanım dosyası aynı kurallardan geçer. */
export function buildMachine(
  states: ReadonlyArray<{ readonly id: string; readonly label?: string; readonly editable?: boolean; readonly tone?: string; readonly aside?: boolean }>,
  transitions: ReadonlyArray<Omit<MachineTransition, 'label'> & { readonly label?: string }>
): Machine {
  const st: MachineState[] = []
  for (const { id, label, editable, tone, aside } of states) {
    if (!STATE.test(id)) throw new FieldSpecError(`"${id}": durum adı küçük harf, rakam ve _ olmalı (örnek: draft)`)
    if (st.some((s) => s.id === id)) throw new FieldSpecError(`"${id}": durum iki kez tanımlanmış`)
    if (id.length > 30) throw new FieldSpecError(`"${id}": durum adı en çok 30 karakter`)
    checkLabel(`"${id}"`, label)
    if (tone && !STATE_TONES.includes(tone as StateTone)) throw new FieldSpecError(`"${id}": durum rengi ${STATE_TONES.join(', ')} olmalı`)
    if (aside && !st.length) throw new FieldSpecError(`"${id}": ilk durum yan durum olamaz`)
    // İlk durumda işaret gereksizdir.
    st.push({ id, label: label || id, ...(editable && st.length ? { editable } : {}), ...(tone ? { tone: tone as StateTone } : {}), ...(aside ? { aside } : {}) })
  }
  if (st.length < 2) throw new FieldSpecError('en az iki durum gerekli (--states "draft=Taslak,done=Tamamlandı")')
  const first = transitions.find((t) => t.approval)
  if (first && !st.some((s) => s.id === APPROVAL_PENDING)) {
    const at = st.findIndex((s) => s.id === first.from[0])
    if (at >= 0) st.splice(at + 1, 0, { id: APPROVAL_PENDING, label: 'Onay bekliyor', tone: 'warning', aside: true })
  }
  if (first && st[0]!.id === APPROVAL_PENDING) throw new FieldSpecError('onay bekleme durumu ilk durum olamaz')
  if (st.some((s) => s.id === APPROVAL_PENDING && s.editable)) throw new FieldSpecError('onay bekleyen kayıt düzenlenemez')
  const known = new Set(st.map((s) => s.id))
  const tr: MachineTransition[] = []
  for (const { id, label, from, to, group, requireLines, requireFields, ask, bulk, when, set, approval, call } of transitions) {
    if (!TRANSITION.test(id)) throw new FieldSpecError(`"${id}": geçiş adı küçük harf ve tire olmalı (örnek: activate)`)
    if (RESERVED.has(id)) throw new FieldSpecError(`"${id}": bu ad kayıt işlemleri için ayrılmış`)
    if (tr.some((t) => t.id === id)) throw new FieldSpecError(`"${id}": geçiş iki kez tanımlanmış`)
    if (!from.length) throw new FieldSpecError(`"${id}": en az bir kaynak durum gerekli`)
    for (const s of [...from, to]) if (!known.has(s)) throw new FieldSpecError(`"${id}": bilinmeyen durum "${s}"`)
    // Komut çalıştıran ya da alan dolduran düğme kaydı yerinde bırakabilir: aynı fırsattan ikinci teklif, "üzerime al".
    const fills = !!set && Object.keys(set).length > 0
    if (from.includes(to) && ((!call && !fills) || approval)) throw new FieldSpecError(`"${id}": geçiş aynı duruma dönemez (yalnızca komut çalıştıran ya da alan dolduran, onaysız düğme aynı durumda kalabilir)`)
    if (approval && (from.length > 1 || from[0] === APPROVAL_PENDING))
      throw new FieldSpecError(`"${id}": onaya giden düğme tek bir durumdan başlar (onay reddedilince kayıt oraya döner)`)
    if (first && to === APPROVAL_PENDING) throw new FieldSpecError(`"${id}": onay bekleme durumuna yalnızca onay süreci geçirir`)
    checkLabel(`"${id}"`, label)
    checkLabel(`"${id}" grubu`, group)
    tr.push({
      id,
      label: label || id,
      from,
      to,
      ...(group ? { group } : {}),
      ...(requireLines ? { requireLines } : {}),
      ...(requireFields?.length ? { requireFields: [...new Set(requireFields)] } : {}),
      ...(ask?.length ? { ask: ask.map((a) => ({ field: a.field, ...(a.required ? { required: true } : {}) })) } : {}),
      ...(bulk ? { bulk: true } : {}),
      ...(when?.length ? { when } : {}),
      ...(fills ? { set } : {}),
      ...(approval ? { approval } : {}),
      ...(call ? { call } : {}),
    })
  }
  if (!tr.length) throw new FieldSpecError('en az bir geçiş gerekli (--transitions "done=Tamamla:draft>done")')
  const reachable = new Set([st[0]!.id, ...(first ? [APPROVAL_PENDING] : [])])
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

export function parseMachine(states: string, transitions: string): Machine {
  return buildMachine(
    items(states).map((raw) => {
      const [id = '', label] = raw.split('=', 2).map((part) => part.trim())
      return { id, ...(label ? { label } : {}) }
    }),
    items(transitions).map((raw) => {
      const m = /^([^=:]+)(?:=([^:]+))?:([^>]+)>(.+)$/.exec(raw)
      if (!m) throw new FieldSpecError(`"${raw}": ad[=Etiket[@Grup]]:kaynak|kaynak>hedef biçiminde olmalı`)
      const [label = '', group] = (m[2] ?? '').split('@', 2).map((part) => part.trim())
      return {
        id: m[1]!.trim(),
        ...(label ? { label } : {}),
        from: m[3]!.split('|').map((part) => part.trim()),
        to: m[4]!.trim().replace(/!$/, ''),
        ...(m[4]!.trim().endsWith('!') ? { requireLines: true } : {}),
        ...(group ? { group } : {}),
      }
    })
  )
}
