/**
 * Liste hücresindeki görünen metni sıralanabilir değere çevirir.
 *
 * Örnekler Türkçe düzendedir; ondalık ayırıcı ve tarih sırası kullanıcının biçiminden gelir.
 *
 *   '24.12.2026 09:30' → { kind: 'date', value: 202612240930 }
 *   '12.910,80 TRY'    → { kind: 'number', value: 12910.8 }
 *   '1.250'            → { kind: 'number', value: 1250 } (binlik ayracı)
 *   '–', ''            → null (boş hücre; sıralamada her zaman sonda durur)
 */
import { decimalSign, leadingDate } from './format.js'

const TIME = /^[ ,]+(\d{2}):(\d{2})/
const UNITS = /(?<![\p{L}\d])(adet|kg|gr|g|lt|l|m|cm|mm|km|saat|sa|dk|gün|ay|yıl)(?!\p{L})/giu
const CURRENCY = /[₺$€£]|(?<![\p{L}\d])[A-Z]{3}(?![\p{L}\d])/gu
const EMPTY = /^[–—-]?$/

export function isEmptyCell(text) {
  return EMPTY.test(String(text ?? '').trim())
}

export function parseNumber(text) {
  const cleaned = String(text ?? '')
    .replace(/\u2212/g, '-')
    .replace(CURRENCY, '')
    .replace(UNITS, '')
    .replace(/[%\s]/g, '')
  if (!cleaned) return null
  let normalized = cleaned
  if (decimalSign() === '.') normalized = cleaned.replace(/,/g, '')
  else if (cleaned.includes(',')) normalized = cleaned.replace(/\./g, '').replace(',', '.')
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) normalized = cleaned.replace(/\./g, '')
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null
  return Number.parseFloat(normalized)
}

export function parseCell(text) {
  const raw = String(text ?? '').trim()
  if (isEmptyCell(raw)) return null
  const date = leadingDate(raw)
  if (date) {
    const [, hour = '00', minute = '00'] = TIME.exec(raw.slice(date.length)) ?? []
    return { kind: 'date', value: Number(date.replace(/-/g, '') + hour + minute) }
  }
  const number = parseNumber(raw)
  return number === null ? { kind: 'text', value: raw } : { kind: 'number', value: number }
}

/** Dolu hücrelerin en az üçte ikisi aynı türdeyse sütun o türdendir. */
export function columnKind(texts) {
  const parsed = texts.map(parseCell).filter(Boolean)
  for (const kind of ['date', 'number'])
    if (parsed.length && parsed.filter((c) => c.kind === kind).length / parsed.length >= 0.65) return kind
  return 'text'
}

/** Boş hücre yönden bağımsız sonda kalır; sütun türüne uymayan değer dolu değerlerden sonra gelir. */
export function compareCells(a, b, kind, direction = 1) {
  if (kind === 'text') {
    const [ea, eb] = [isEmptyCell(a), isEmptyCell(b)]
    if (ea || eb) return Number(ea) - Number(eb)
    return a.localeCompare(b, 'tr', { numeric: true }) * direction
  }
  const [va, vb] = [a, b].map((text) => {
    const cell = parseCell(text)
    return cell?.kind === kind ? cell.value : null
  })
  if (va === null || vb === null) return Number(va === null) - Number(vb === null)
  return (va - vb) * direction
}
