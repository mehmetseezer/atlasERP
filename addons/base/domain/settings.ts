/**
 * Şirket ayarları kataloğu (Base, "Şirket ayarları"). Değerler metin olarak saklanır; tür ve
 * sınırlar burada tanımlıdır. `source` seçenekleri çalışma anında ana veriden doldurulur.
 */
import { __, translated } from '@atlas/kernel'
export type SettingType = 'text' | 'integer' | 'boolean' | 'select'

export interface SettingDefinition {
  readonly key: string
  readonly group: string
  readonly label: string
  readonly hint: string
  readonly type: SettingType
  readonly defaultValue: string
  readonly options?: ReadonlyArray<{ readonly value: string; readonly label: string }>
  /** Seçenekleri ana veriden gelen seçim alanı. */
  readonly source?: 'payment-terms' | 'incoterms'
  readonly min?: number
  readonly max?: number
}

export const SETTINGS: readonly SettingDefinition[] = translated([
  {
    key: 'documents.default_payment_term',
    group: 'Belgeler',
    label: 'Varsayılan ödeme koşulu',
    hint: 'Carisinde ödeme koşulu olmayan yeni satış ve alış belgelerine önerilir.',
    type: 'select',
    source: 'payment-terms',
    defaultValue: '',
  },
  {
    key: 'documents.default_incoterm',
    group: 'Belgeler',
    label: 'Varsayılan teslim koşulu',
    hint: 'İhracat ve ithalat belgelerine önerilir.',
    type: 'select',
    source: 'incoterms',
    defaultValue: '',
  },
  {
    key: 'documents.backdating_days',
    group: 'Belgeler',
    label: 'Geriye tarihli belge sınırı (gün)',
    hint: 'Bugünden en çok kaç gün önceye belge kesilebilir. 0: sınır yok.',
    type: 'integer',
    defaultValue: '0',
    min: 0,
    max: 365,
  },
  {
    key: 'finance.document_rate_type',
    group: 'Finans',
    label: 'Belgelerde kullanılacak kur',
    hint: 'Döviz belgeleri belge tarihindeki bu kurla TL’ye çevrilir. VUK’a göre genellikle döviz alış kuru kullanılır.',
    type: 'select',
    defaultValue: 'buying',
    options: [
      { value: 'buying', label: 'Döviz alış' },
      { value: 'selling', label: 'Döviz satış' },
      { value: 'effective_buying', label: 'Efektif alış' },
      { value: 'effective_selling', label: 'Efektif satış' },
    ],
  },
  {
    key: 'stock.quantity_decimals',
    group: 'Stok',
    label: 'Miktar ondalık basamağı',
    hint: 'Belgelerde ve stok kayıtlarında miktarın kaç ondalıkla tutulacağı.',
    type: 'integer',
    defaultValue: '3',
    min: 0,
    max: 6,
  },
])

export function settingDefinition(key: string): SettingDefinition | undefined {
  return SETTINGS.find((s) => s.key === key)
}

/** Değeri doğrular ve normalleştirir; hatada Türkçe ileti döner. */
export function normalizeSetting(
  def: SettingDefinition,
  raw: string,
  allowed: ReadonlySet<string> | undefined
): { value: string } | { error: string } {
  const value = raw.trim()
  if (def.type === 'boolean') {
    if (value !== 'true' && value !== 'false') return { error: __('evet ya da hayır olmalı') }
    return { value }
  }
  if (def.type === 'integer') {
    if (!/^-?\d+$/.test(value)) return { error: __('tam sayı olmalı') }
    const n = Number(value)
    if (def.min !== undefined && n < def.min) return { error: `en az ${def.min} olabilir` }
    if (def.max !== undefined && n > def.max) return { error: __('en çok {max} olabilir', { max: def.max }) }
    return { value: String(n) }
  }
  if (def.type === 'select') {
    if (value === '' && def.defaultValue === '') return { value }
    if (!allowed?.has(value)) return { error: __('listeden seçilmeli') }
    return { value }
  }
  if (value.length > 200) return { error: __('en çok 200 karakter olabilir') }
  return { value }
}
