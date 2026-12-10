/**
 * Atlas ERP — Centralized Locale, Date & Currency Formatting Utility (SSOT)
 * Eliminates hardcoded day/month arrays and scattered toLocaleString calls across addons.
 * Uses native Intl APIs for zero-dependency scalability and multi-locale readiness.
 */

export const DEFAULT_LOCALE = process.env.ATLAS_LOCALE || 'tr-TR'
export const DEFAULT_CURRENCY = process.env.ATLAS_CURRENCY || 'TRY'

const shortDayFormatters = new Map<string, Intl.DateTimeFormat>()
const shortMonthFormatters = new Map<string, Intl.DateTimeFormat>()

function getFormatter(
  cache: Map<string, Intl.DateTimeFormat>,
  locale: string,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  let fmt = cache.get(locale)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, options)
    cache.set(locale, fmt)
  }
  return fmt
}

/**
 * Returns localized short weekday name (e.g. "Pzt", "Sal" for tr-TR).
 */
export function getShortDayName(date: Date, locale = DEFAULT_LOCALE): string {
  return getFormatter(shortDayFormatters, locale, { weekday: 'short' }).format(date)
}

/**
 * Returns localized short month name (e.g. "Oca", "Şub" for tr-TR).
 */
export function getShortMonthName(date: Date, locale = DEFAULT_LOCALE): string {
  return getFormatter(shortMonthFormatters, locale, { month: 'short' }).format(date)
}

/**
 * Returns ISO-8601 week number (1–53) for a given Date.
 */
export function getIsoWeekNumber(date: Date): number {
  const target = new Date(date.valueOf())
  const dayNr = (date.getDay() + 6) % 7
  target.setDate(target.getDate() - dayNr + 3)
  const firstThursday = target.valueOf()
  target.setMonth(0, 1)
  if (target.getDay() !== 4) {
    target.setMonth(0, 1 + ((4 - target.getDay() + 7) % 7))
  }
  return 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000)
}

/**
 * Formats a numeric monetary value using Intl.NumberFormat.
 */
export function formatCurrency(
  amount: number | string | null | undefined,
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE
): string {
  const numeric = Number(amount) || 0
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric)
}
