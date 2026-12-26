/**
 * Barkod okutmanın satırlara işlenmesi (saf mantık; DOM'suz). Miktarlar en çok üç ondalıklıdır ve bin katı
 * tamsayıyla toplanır.
 */
const milli = (v) => Math.round(Number(String(v || '0').replace(',', '.')) * 1000) || 0
const text = (m) => String(m / 1000)

export const addQty = (a, b) => text(milli(a) + milli(b))

/** Okutmanın düşeceği satır: önce miktarı dolmamış olan. `rows`: { id, qty, remaining } */
export function pickRow(rows, transferLines) {
  const own = transferLines.flatMap((l) => {
    const row = rows.find((r) => r.id === l.lineId)
    return row ? [{ row, qty: l.qty }] : []
  })
  return own.find(({ row, qty }) => milli(row.qty) + milli(qty) <= milli(row.remaining)) ?? null
}

/** Lot alanı "LOT1: 5, LOT2: 3: 2027-06-30", seri alanı "SN1, SN2" biçimindedir. Aynı seri ikinci kez eklenmez (null). */
export function addLot(current, { code, qty, expiry, serial }) {
  const parts = String(current || '')
    .split(/[,\n;]/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (serial) return parts.includes(code) ? null : [...parts, code].join(', ')
  const at = parts.findIndex((p) => p.split(':')[0].trim() === code)
  if (at < 0) return [...parts, [code, text(milli(qty)), expiry].filter(Boolean).join(': ')].join(', ')
  const [, had, ...rest] = parts[at].split(':').map((x) => x.trim())
  parts[at] = [code, addQty(had, qty), ...rest].join(': ')
  return parts.join(', ')
}
