import { DateTime } from 'luxon'

/**
 * 📅 Güvenli DateTime Ayrıştırıcı
 * SQLite veya harici API'lerden gelen SQL string ('YYYY-MM-DD HH:mm:ss'),
 * ISO 8601 string ('2026-08-29T...') veya DateTime nesnelerini güvenle Luxon DateTime'a dönüştürür.
 */
export function safeDateTime(value: any): DateTime | null {
  if (!value) return null
  if (value instanceof DateTime) return value.isValid ? value : null

  if (typeof value === 'string') {
    const sqlDt = DateTime.fromSQL(value)
    if (sqlDt.isValid) return sqlDt

    const isoDt = DateTime.fromISO(value)
    if (isoDt.isValid) return isoDt

    const jsDt = DateTime.fromJSDate(new Date(value))
    if (jsDt.isValid) return jsDt
  }

  if (value instanceof Date) {
    const jsDt = DateTime.fromJSDate(value)
    return jsDt.isValid ? jsDt : null
  }

  return null
}

/**
 * Lucid ORM @column.dateTime() için standart consume fonksiyonu
 */
export const dateTimeConsume = (value: any): DateTime | null => safeDateTime(value)
