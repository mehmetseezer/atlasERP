/**
 * ⚡ Base & Core System Zengin Domain Tanımları & SSOT
 */

export const SYSTEM_DEFAULTS = {
  currency: 'TRY',
  currencySymbol: '₺',
  locale: 'tr-TR',
  timezone: 'Europe/Istanbul',
  defaultVatRate: 0.20,
} as const

/**
 * 🏛️ Varsayılan Para Birimleri Tohum Listesi
 */
export const DEFAULT_CURRENCIES = [
  { code: 'TRY', name: 'Türk Lirası', symbol: '₺', rate: 1.0, isBase: true, isActive: true },
  { code: 'USD', name: 'Amerikan Doları', symbol: '$', rate: 34.25, isBase: false, isActive: true },
  { code: 'EUR', name: 'Euro', symbol: '€', rate: 37.50, isBase: false, isActive: true },
  { code: 'GBP', name: 'İngiliz Sterlini', symbol: '£', rate: 44.80, isBase: false, isActive: true },
  { code: 'CHF', name: 'İsviçre Frangı', symbol: 'CHF', rate: 39.90, isBase: false, isActive: true },
  { code: 'CAD', name: 'Kanada Doları', symbol: 'C$', rate: 25.10, isBase: false, isActive: false },
  { code: 'JPY', name: 'Japon Yeni (100)', symbol: '¥', rate: 23.40, isBase: false, isActive: false },
  { code: 'SAR', name: 'Suudi Arabistan Riyali', symbol: 'SR', rate: 9.12, isBase: false, isActive: false },
  { code: 'AED', name: 'BAE Dirhemi', symbol: 'AED', rate: 9.32, isBase: false, isActive: false },
] as const

/**
 * 💵 Para Birimi Sembol Eşleme Tablosu
 */
export const CURRENCY_SYMBOLS: Record<string, string> = {
  TRY: '₺',
  USD: '$',
  EUR: '€',
  GBP: '£',
  CHF: 'CHF',
  CAD: 'C$',
  JPY: '¥',
  SAR: 'SR',
  AED: 'AED',
  AUD: 'A$',
  CNY: '¥',
  RUB: '₽',
} as const

export type CurrencyCode = (typeof DEFAULT_CURRENCIES)[number]['code']
