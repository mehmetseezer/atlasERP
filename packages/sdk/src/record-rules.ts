/**
 * Kaydın alanları arasındaki kurallar (ADR-0058): kaydederken denetlenen kontroller ve düğmenin çalışma koşulları.
 * Kuralların kendisi üretilen `application/<kayıt>.ts` içindedir; karşılaştırma burada durur ki düzeltmesi bütün
 * modüllere ulaşsın.
 */
import { compareDecimals } from './report.ts'

export const RULE_OPS = ['filled', 'empty', 'eq', 'ne', 'gt', 'gte', 'lt', 'lte'] as const
export type RuleOp = (typeof RULE_OPS)[number]

export interface RecordRule<C extends string = string> {
  readonly column: C
  /** Hatanın gösterileceği alan */
  readonly path: string
  readonly op: RuleOp
  /** Sayılar değer olarak, öbürleri metin olarak karşılaştırılır (tarih YYYY-AA-GG) */
  readonly numeric?: boolean
  /** Karşılaştırılan başka kolon ya da sabit değer; tarihte `today` bugündür */
  readonly other?: C
  readonly value?: string
  /** Kural yalnızca bu kolon bu değerlerden birindeyken geçerlidir */
  readonly when?: { readonly column: C; readonly values: readonly string[] }
  readonly message: string
}

const textOf = (value: unknown): string => (value === null || value === undefined ? '' : String(value))

function holds(rule: RecordRule, left: string, right: string): boolean {
  if (rule.op === 'filled') return left !== ''
  if (rule.op === 'empty') return left === ''
  // Boş değer hiçbir şeye eşit değildir ve sıralanmaz.
  if (left === '' || right === '') return rule.op === 'ne' && left !== right
  const order = rule.numeric ? compareDecimals(left, right) : left < right ? -1 : left > right ? 1 : 0
  return { eq: order === 0, ne: order !== 0, gt: order > 0, gte: order >= 0, lt: order < 0, lte: order <= 0 }[rule.op]
}

/**
 * Sağlanmayan kurallar. `skipBlank`: karşılaştırılan taraflardan biri boşsa kural denetlenmez (kaydederken);
 * düğme koşulunda boş değer koşulu sağlamaz.
 */
export function brokenRules<C extends string>(
  rules: ReadonlyArray<RecordRule<C>>,
  row: Readonly<Record<C, unknown>>,
  o: { readonly today: string; readonly skipBlank?: boolean }
): Array<{ path: string; message: string }> {
  return rules
    .filter((rule) => {
      if (rule.when && !rule.when.values.includes(textOf(row[rule.when.column]))) return false
      const left = textOf(row[rule.column])
      const right = rule.other ? textOf(row[rule.other]) : rule.value === 'today' ? o.today : (rule.value ?? '')
      const compares = rule.op !== 'filled' && rule.op !== 'empty'
      if (o.skipBlank && compares && (left === '' || right === '')) return false
      return !holds(rule, left, right)
    })
    .map(({ path, message }) => ({ path, message }))
}
