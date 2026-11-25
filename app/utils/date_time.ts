import { DateTime } from 'luxon'

/**
 * 🌍 Atlas ERP Zaman Dilimi Konfigürasyonu
 */
export const APP_TIMEZONE = 'Europe/Istanbul'
export const DB_TIMEZONE = 'utc'

/**
 * 📅 Güvenli DateTime Dönüştürücü (Type-Safe / Strict TypeScript)
 *
 * Database (UTC / SQL) → Lucid Model (Luxon DateTime) → Application (Europe/Istanbul)
 *
 * @param value DB veya dış kaynaktan gelen bilinmeyen değer (unknown)
 * @param targetZone Hedef zaman dilimi (Varsayılan: Europe/Istanbul)
 */
export function safeDateTime(value: unknown, targetZone: string = APP_TIMEZONE): DateTime | null {
  if (value === null || value === undefined) {
    return null
  }

  // 1. Zaten Luxon DateTime nesnesi ise
  if (DateTime.isDateTime(value)) {
    return value.isValid ? value.setZone(targetZone) : null
  }

  // 2. Javascript Date nesnesi ise
  if (value instanceof Date) {
    const result = DateTime.fromJSDate(value, { zone: targetZone })
    return result.isValid ? result : null
  }

  // 3. String ise (SQL timestamp veya ISO 8601)
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null

    // SQL formatı ('2026-08-29 20:00:00')
    let result = DateTime.fromSQL(trimmed, { zone: DB_TIMEZONE })
    if (result.isValid) {
      return result.setZone(targetZone)
    }

    // ISO 8601 formatı ('2026-08-29T17:00:00.000Z')
    result = DateTime.fromISO(trimmed, { setZone: true })
    if (result.isValid) {
      return result.setZone(targetZone)
    }
  }

  return null
}

/**
 * ⚡ Lucid ORM @column.dateTime({ consume: dateTimeConsume }) için standart consume fonksiyonu
 */
export const dateTimeConsume = (value: unknown): DateTime | null => safeDateTime(value)

/**
 * 📆 Tarih Formatlama (Örn: 29.08.2026)
 */
export function formatDate(value: unknown, format: string = 'dd.MM.yyyy'): string {
  const dt = safeDateTime(value)
  return dt ? dt.toFormat(format) : '—'
}

/**
 * ⏰ Tarih & Saat Formatlama (Örn: 29.08.2026 20:15)
 */
export function formatDateTime(value: unknown, format: string = 'dd.MM.yyyy HH:mm'): string {
  const dt = safeDateTime(value)
  return dt ? dt.toFormat(format) : '—'
}

/**
 * ✅ Geçerli bir tarih olup olmadığını doğrular
 */
export function isValidDateTime(value: unknown): boolean {
  const dt = safeDateTime(value)
  return dt !== null && dt.isValid
}

/**
 * 🌐 İstenen kullanıcı zaman dilimine dönüştürür
 */
export function toUserZone(dt: DateTime | null, zone: string = APP_TIMEZONE): DateTime | null {
  if (!dt || !dt.isValid) return null
  return dt.setZone(zone)
}
