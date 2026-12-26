/** Sayfa ve sorgu tasarımcılarının ortak koşul seçenekleri; karşılaştırmaların anlamı packages/sdk page.ts PageCondition'dadır. */
let counter = 0
export const rowKey = () => `p${++counter}`
/** Değer isteyen koşullar */
export const VALUED = ['in', 'not-in', 'within', 'gte', 'lte']

export const conditionsFor = (kind) => [
  ...(['enum', 'bool', 'text'].includes(kind) ? [{ value: 'in', label: 'eşittir' }, { value: 'not-in', label: 'eşit değildir' }] : []),
  ...(kind === 'date' ? [{ value: 'past', label: 'bugünden önce' }, { value: 'future', label: 'bugünden sonra' }, { value: 'month', label: 'bu ay' }, { value: 'within', label: 'şu kadar gün içinde' }] : []),
  ...(kind === 'number' ? [{ value: 'gte', label: 'en az' }, { value: 'lte', label: 'en çok' }] : []),
  { value: 'filled', label: 'dolu' },
  { value: 'empty', label: 'boş' },
]

export function valuesFor(field) {
  if (field?.kind === 'bool') return [{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }]
  return Object.entries(field?.options || {}).map(([value, label]) => ({ value, label }))
}

export const openConditions = (where) => (where || []).map((c) => ({ key: rowKey(), field: c.field, is: c.is, values: [...(c.values || [])] }))

/** Değeri henüz seçilmemiş koşul yazılmaz. */
export const writeConditions = (where) =>
  where
    .map((c) => ({ field: c.field, is: c.is, ...(VALUED.includes(c.is) ? { values: c.values.map((v) => (['gte', 'lte'].includes(c.is) ? v.trim().replace(',', '.') : v)).filter(Boolean) } : {}) }))
    .filter((c) => !c.values || c.values.length)
