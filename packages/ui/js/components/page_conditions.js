/** Sayfa ve sorgu tasarımcılarının ortak koşul seçenekleri; karşılaştırmaların anlamı packages/sdk page.ts PageCondition'dadır. */
import { __ } from '../lib/i18n.js'
let counter = 0
export const rowKey = () => `p${++counter}`
/** Değer isteyen koşullar */
export const VALUED = ['in', 'not-in', 'within', 'gte', 'lte']

export const conditionsFor = (kind) => [
  ...(['enum', 'bool', 'text'].includes(kind) ? [{ value: 'in', label: __('eşittir') }, { value: 'not-in', label: __('eşit değildir') }] : []),
  ...(kind === 'date' ? [{ value: 'past', label: __('bugünden önce') }, { value: 'future', label: __('bugünden sonra') }, { value: 'month', label: __('bu ay') }, { value: 'within', label: __('şu kadar gün içinde') }] : []),
  ...(kind === 'number' ? [{ value: 'gte', label: __('en az') }, { value: 'lte', label: __('en çok') }] : []),
  { value: 'filled', label: __('dolu') },
  { value: 'empty', label: __('boş') },
]

export function valuesFor(field) {
  if (field?.kind === 'bool') return [{ value: 'true', label: __('Evet') }, { value: 'false', label: __('Hayır') }]
  return Object.entries(field?.options || {}).map(([value, label]) => ({ value, label }))
}

export const openConditions = (where) => (where || []).map((c) => ({ key: rowKey(), field: c.field, is: c.is, values: [...(c.values || [])] }))

/** Değeri henüz seçilmemiş koşul yazılmaz. */
export const writeConditions = (where) =>
  where
    .map((c) => ({ field: c.field, is: c.is, ...(VALUED.includes(c.is) ? { values: c.values.map((v) => (['gte', 'lte'].includes(c.is) ? v.trim().replace(',', '.') : v)).filter(Boolean) } : {}) }))
    .filter((c) => !c.values || c.values.length)
