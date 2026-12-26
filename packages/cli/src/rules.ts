/**
 * Alanlar arası kurallar (ADR-0058): kaydederken denetlenen kontroller (`checks`), düğmenin çalışma koşulları
 * (`transitions[].when`) ve düğmenin yazdığı değerler (`transitions[].set`).
 *
 *   checks: [{ "field": "endsOn", "op": "gte", "other": "startsOn" }]
 *   when:   [{ "field": "amount", "op": "gt", "value": "0" }]
 *   set:    { "closedOn": "$today", "closedById": "$me", "result": "ok", "billed": "$amount" }
 */
import { RULE_OPS, type RuleOp } from '@atlas/sdk'
import { checkLabel, FieldSpecError, isUser, isNumeric, isTextual, refuseGuarded, valueProblem, type Field } from './fields.ts'
import type { ConditionInput, Machine } from './machine.ts'

export interface CheckInput extends ConditionInput {
  /** Kural yalnızca bu alan bu değerlerden birindeyken geçerlidir */
  readonly when?: { readonly field: string; readonly values: readonly string[] }
}
export interface RulesInput {
  readonly checks?: readonly CheckInput[]
}

export interface Condition {
  readonly field: Field
  readonly op: RuleOp
  readonly other?: Field
  /** Kolondaki biçimiyle: evet/hayır '1' ve '0' */
  readonly value?: string
  readonly when?: { readonly field: Field; readonly values: readonly string[] }
  readonly message: string
}
/** Düğmenin yazdığı değer: sabit, bugün, oturumdaki kullanıcı ya da kaydın başka alanı */
export type SetValue = { readonly kind: 'const'; readonly text: string } | { readonly kind: 'today' } | { readonly kind: 'me' } | { readonly kind: 'field'; readonly from: Field }
export interface StepRule {
  readonly transition: string
  readonly conditions: readonly Condition[]
  readonly set: ReadonlyArray<{ readonly field: Field; readonly value: SetValue }>
}
export interface Rules {
  readonly checks: readonly Condition[]
  readonly steps: readonly StepRule[]
}
export const NO_RULES: Rules = { checks: [], steps: [] }

const MAX_RULES = 20
const ORDERED = ['gt', 'gte', 'lt', 'lte']
const PHRASE: Readonly<Record<RuleOp, (right: string) => string>> = {
  filled: () => 'dolu olmalı',
  empty: () => 'boş olmalı',
  eq: (r) => `${r} olmalı`,
  ne: (r) => `${r} olmamalı`,
  gt: (r) => `${r} değerinden büyük olmalı`,
  gte: (r) => `en az ${r} olmalı`,
  lt: (r) => `${r} değerinden küçük olmalı`,
  lte: (r) => `en çok ${r} olmalı`,
}
/** "Başlangıç tarihi" → "Başlangıç " */
const dated = (label: string) => label.replace(/\s*tarihi$/iu, '').replace(/(.)$/, '$1 ')
const DATE_PHRASE: Readonly<Partial<Record<RuleOp, (right: string) => string>>> = {
  eq: (r) => `${dated(r)}tarihi olmalı`,
  ne: (r) => `${dated(r)}tarihi olmamalı`,
  gt: (r) => `${dated(r)}tarihinden sonra olmalı`,
  gte: (r) => `${dated(r)}tarihinden önce olamaz`,
  lt: (r) => `${dated(r)}tarihinden önce olmalı`,
  lte: (r) => `${dated(r)}tarihinden sonra olamaz`,
}

/** Karşılaştırılabilen türler aynı kümededir. */
const family = (f: Field) => (isNumeric(f) ? 'number' : isTextual(f) ? 'text' : f.type === 'relation' ? `relation:${f.target?.module ?? ''}.${f.target?.entity}` : f.type)
const stored = (f: Field, value: string) => (f.type === 'bool' ? (value === 'true' ? '1' : '0') : value)
const shown = (f: Field, value: string) =>
  f.type === 'bool' ? (value === 'true' ? '"Evet"' : '"Hayır"') : f.type === 'select' ? `"${f.options!.find((o) => o.value === value)?.label ?? value}"` : f.type === 'date' ? (value === 'today' ? 'bugünün' : value.split('-').reverse().join('.')) : value

export interface RuleTarget {
  readonly fields: readonly Field[]
  readonly machine?: Machine | undefined
  readonly ownership?: { readonly field: string; readonly team?: { readonly field: string } } | undefined
  readonly unique?: ReadonlyArray<{ readonly fields: readonly string[] }> | undefined
}

export function resolveRules(input: RulesInput, t: RuleTarget): Rules {
  const pick = (at: string, name: string): Field => {
    const f = t.fields.find((x) => x.name === name)
    if (!f) throw new FieldSpecError(`${at}: "${name}" alanı yok`)
    refuseGuarded(at, f)
    return f
  }
  const condition = (at: string, c: ConditionInput): Omit<Condition, 'when'> => {
    const field = pick(at, c.field)
    if (!RULE_OPS.includes(c.op as RuleOp)) throw new FieldSpecError(`${at}: karşılaştırma ${RULE_OPS.join(', ')} olmalı`)
    const op = c.op as RuleOp
    checkLabel(`${at} açıklaması`, c.message)
    const say = (right: string) => c.message?.trim() || `${field.label} ${((field.type === 'date' && DATE_PHRASE[op]) || PHRASE[op])(right)}.`
    if (op === 'filled' || op === 'empty') {
      if (c.other !== undefined || c.value !== undefined) throw new FieldSpecError(`${at}: "${op}" karşılaştırma değeri almaz`)
      if (field.type === 'bool') throw new FieldSpecError(`${at}: evet/hayır alanı (${field.name}) her zaman doludur; "eq" kullanın`)
      return { field, op, message: say('') }
    }
    if ((c.other === undefined) === (c.value === undefined)) throw new FieldSpecError(`${at}: karşılaştırılacak alan ya da değerden biri verilmeli`)
    if (field.type === 'textarea') throw new FieldSpecError(`${at}: uzun metin (${field.name}) yalnızca dolu ya da boş diye denetlenir`)
    if (ORDERED.includes(op) && !isNumeric(field) && field.type !== 'date') throw new FieldSpecError(`${at}: büyük ve küçük karşılaştırması sayı ve tarih alanında yapılır`)
    if (c.other !== undefined) {
      const other = pick(at, c.other)
      if (other === field) throw new FieldSpecError(`${at}: alan kendisiyle karşılaştırılamaz`)
      if (family(other) !== family(field) || other.type === 'textarea') throw new FieldSpecError(`${at}: "${field.name}" ile "${other.name}" karşılaştırılamaz (türleri farklı)`)
      return { field, op, other, message: say(other.label) }
    }
    const value = c.value!.trim()
    if (field.type === 'relation') throw new FieldSpecError(`${at}: kayıt bağlantısı (${field.name}) sabit değerle karşılaştırılamaz`)
    if (!value) throw new FieldSpecError(`${at}: değer boş; boşluğu denetlemek için "filled" ya da "empty" kullanın`)
    if (!(field.type === 'date' && value === 'today')) {
      const { min: _min, max: _max, ...open } = field
      const problem = valueProblem(open, value)
      if (problem) throw new FieldSpecError(`${at}: "${value}" uygun değil (${problem})`)
    }
    return { field, op, value: stored(field, value), message: say(shown(field, value)) }
  }

  if ((input.checks?.length ?? 0) > MAX_RULES) throw new FieldSpecError(`en çok ${MAX_RULES} kontrol tanımlanır`)
  const checks = (input.checks ?? []).map((c, i): Condition => {
    const at = `${i + 1}. kontrol`
    const rule = condition(at, c)
    if ([rule.field, rule.other].every((f) => !f || f.readOnly || f.type === 'number')) throw new FieldSpecError(`${at}: kullanıcının düzeltebileceği bir alan içermeli`)
    if (!c.when) return rule
    const by = pick(at, c.when.field)
    if (by.type !== 'select' && by.type !== 'bool') throw new FieldSpecError(`${at}: koşul seçim listesi ya da evet/hayır alanına bakar`)
    if (!c.when.values.length) throw new FieldSpecError(`${at}: koşul için en az bir değer seçin`)
    const bad = c.when.values.find((v) => valueProblem(by, v))
    if (bad !== undefined) throw new FieldSpecError(`${at}: "${by.name}" alanında "${bad}" değeri yok`)
    return { ...rule, when: { field: by, values: c.when.values.map((v) => stored(by, v)) } }
  })

  const steps = (t.machine?.transitions ?? []).flatMap((step): StepRule[] => {
    if (!step.when?.length && !Object.keys(step.set ?? {}).length) return []
    const at = `"${step.id}" düğmesi`
    if ((step.when?.length ?? 0) > MAX_RULES) throw new FieldSpecError(`${at}: en çok ${MAX_RULES} koşul tanımlanır`)
    const conditions = (step.when ?? []).map((c, i) => condition(`${at}, ${i + 1}. koşul`, c))
    const set = Object.entries(step.set ?? {}).map(([name, raw]) => {
      const where = `${at}, "${name}" alanını doldurma`
      const field = pick(where, name)
      if (step.ask?.some((a) => a.field === name)) throw new FieldSpecError(`${where}: düğme bu alanı zaten soruyor`)
      if (step.call?.result === name) throw new FieldSpecError(`${where}: alana komutun oluşturduğu kayıt yazılıyor`)
      if (field.type === 'code' || field.type === 'number') throw new FieldSpecError(`${where}: ${field.type} alanı düğmeyle değişmez`)
      if (field.showWhen) throw new FieldSpecError(`${where}: koşullu alan doldurulamaz; kayıt düzenlenince silinebilir`)
      if (t.unique?.some((u) => u.fields.includes(name))) throw new FieldSpecError(`${where}: alan birlikte benzersiz kuralında`)
      if (t.ownership?.team?.field === name) throw new FieldSpecError(`${where}: kaydın ekibi düğmeyle değiştirilemez`)
      if (t.ownership?.field === name && raw !== '$me') throw new FieldSpecError(`${where}: kaydın sahibi yalnızca düğmeye basan kullanıcı olabilir`)
      return { field, value: valueOf(where, field, raw) }
    })
    return [{ transition: step.id, conditions, set }]
  })
  return { checks, steps }

  function valueOf(at: string, field: Field, raw: string): SetValue {
    if (raw === '$today') {
      if (field.type !== 'date') throw new FieldSpecError(`${at}: bugün yalnızca tarih alanına yazılır`)
      return { kind: 'today' }
    }
    if (raw === '$me') {
      if (!isUser(field)) throw new FieldSpecError(`${at}: düğmeye basan kullanıcı yalnızca kullanıcı bağlantısına (base.user) yazılır`)
      return { kind: 'me' }
    }
    if (raw.startsWith('$')) {
      const from = pick(at, raw.slice(1))
      if (from === field) throw new FieldSpecError(`${at}: alan kendisinden doldurulamaz`)
      const wider = field.type === 'textarea' ? isTextual(from) : from.type === field.type && (field.type !== 'relation' || family(from) === family(field)) && !field.format
      const sameOptions = field.type !== 'select' || from.options!.every((o) => field.options!.some((x) => x.value === o.value))
      if (!wider || !sameOptions) throw new FieldSpecError(`${at}: "${from.name}" alanının değeri buraya yazılamaz (türleri farklı)`)
      if (field.required && field.type !== 'bool' && !from.required) throw new FieldSpecError(`${at}: zorunlu alana boş olabilen "${from.name}" yazılamaz`)
      if (field.min !== undefined || field.max !== undefined) throw new FieldSpecError(`${at}: sınırı olan alana başka alanın değeri yazılamaz`)
      return { kind: 'field', from }
    }
    if (raw === '') {
      if (field.required || field.type === 'bool') throw new FieldSpecError(`${at}: ${field.type === 'bool' ? 'evet/hayır' : 'zorunlu'} alan boşaltılamaz`)
      return { kind: 'const', text: '' }
    }
    if (field.type === 'relation') throw new FieldSpecError(`${at}: kayıt bağlantısına sabit değer yazılamaz`)
    const problem = valueProblem(field, raw)
    if (problem) throw new FieldSpecError(`${at}: "${raw}" uygun değil (${problem})`)
    return { kind: 'const', text: raw }
  }
}

/** Tanım dosyasındaki biçim; kontrol yoksa anahtar yazılmaz. */
export const rulesInput = (d: RulesInput): RulesInput => (d.checks?.length ? { checks: d.checks } : {})

