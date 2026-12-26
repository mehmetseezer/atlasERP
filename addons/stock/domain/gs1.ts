/**
 * GS1 etiketi (GS1-128, DataMatrix): tek okutmada ürün, lot, son kullanma tarihi ve miktar taşır.
 * Okuyucu ya ham veriyi (FNC1 yerine GS karakteri, \x1d) ya da "(01)...(10)..." yazımını gönderir.
 */
export interface Gs1Data {
  /** 14 hane */
  readonly gtin: string
  readonly lot?: string
  readonly serial?: string
  /** YYYY-AA-GG */
  readonly expiry?: string
  readonly count?: string
}

const GS = '\x1d'
const FIXED: Readonly<Record<string, number>> = { '00': 18, '01': 14, '02': 14, '11': 6, '13': 6, '15': 6, '17': 6, '20': 2 }
const VARIABLE = new Set(['10', '21', '30', '37'])

/** YYAAGG; gün 00 ise ayın son günü */
function date(v: string): string | undefined {
  const [y, m, d] = [2000 + Number(v.slice(0, 2)), Number(v.slice(2, 4)), Number(v.slice(4, 6))]
  if (!/^\d{6}$/.test(v) || m < 1 || m > 12 || d > 31) return undefined
  return new Date(Date.UTC(y, d === 0 ? m : m - 1, d)).toISOString().slice(0, 10)
}

function elements(raw: string): Map<string, string> | undefined {
  const out = new Map<string, string>()
  if (raw.startsWith('(')) {
    for (const m of raw.matchAll(/\((\d{2,4})\)([^(]*)/g)) out.set(m[1]!, m[2]!.trim())
    return out
  }
  let rest = raw
  while (rest) {
    if (rest.startsWith(GS)) {
      rest = rest.slice(1)
      continue
    }
    const ai = rest.slice(0, 2)
    const fixed = FIXED[ai]
    if (fixed) {
      const value = rest.slice(2, 2 + fixed)
      if (value.length !== fixed || !/^\d+$/.test(value)) return undefined
      out.set(ai, value)
      rest = rest.slice(2 + fixed)
    } else if (VARIABLE.has(ai)) {
      const end = rest.indexOf(GS)
      out.set(ai, end < 0 ? rest.slice(2) : rest.slice(2, end))
      rest = end < 0 ? '' : rest.slice(end + 1)
    } else break // Stokun kullanmadığı alan: öncesinde okunanlar yeter.
  }
  return out
}

/** GS1 etiketi değilse undefined (düz EAN, iç kod, lokasyon barkodu). */
export function parseGs1(code: string): Gs1Data | undefined {
  const raw = code.trim().replace(/^\](C1|d2|Q3|e0)/, '')
  if (!/^(\(01\)|01\d{14})/.test(raw.startsWith(GS) ? raw.slice(1) : raw)) return undefined
  const found = elements(raw)
  const gtin = found?.get('01')
  if (!found || !gtin || !/^\d{14}$/.test(gtin)) return undefined
  const lot = found.get('10')
  const serial = found.get('21')
  const expiry = date(found.get('17') ?? found.get('15') ?? '')
  const count = found.get('37') ?? found.get('30')
  return { gtin, ...(lot ? { lot } : {}), ...(serial ? { serial } : {}), ...(expiry ? { expiry } : {}), ...(count && /^\d{1,8}$/.test(count) && Number(count) > 0 ? { count } : {}) }
}

/** Ürün kartındaki barkod kısa yazılmış olabilir: GTIN-14, EAN-13, UPC-A, EAN-8 */
export const gtinForms = (gtin: string): string[] => [gtin, ...[13, 12, 8].filter((n) => /^0*$/.test(gtin.slice(0, 14 - n))).map((n) => gtin.slice(14 - n))]
