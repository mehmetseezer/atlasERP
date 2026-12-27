// i18n:off — TCMB dosyasının öğe adları
import type { TcmbRateInput } from '../../contracts/index.ts'
import type { RateSource, TcmbBulletin } from '../../application/ports/finance-store.ts'

/**
 * TCMB günlük kur dosyası (https://www.tcmb.gov.tr/kurlar). Bugünün bülteni `today.xml`,
 * geçmiş günler `YYYYMM/DDMMYYYY.xml` adresindedir. Hafta sonu ve tatilde dosya yoktur (404).
 * Taban adres `ATLAS_TCMB_BASE_URL` ile değiştirilebilir (test ve vekil sunucu için).
 */
export class TcmbRateSource implements RateSource {
  readonly #baseUrl: string
  readonly #timeoutMs: number

  constructor(options: { baseUrl?: string; timeoutMs?: number } = {}) {
    this.#baseUrl = (options.baseUrl ?? 'https://www.tcmb.gov.tr/kurlar').replace(/\/+$/, '')
    this.#timeoutMs = options.timeoutMs ?? 20_000
  }

  async fetchBulletin(date?: string): Promise<TcmbBulletin | undefined> {
    const url = `${this.#baseUrl}/${date ? bulletinPath(date) : 'today.xml'}`
    const response = await fetch(url, { signal: AbortSignal.timeout(this.#timeoutMs) })
    if (response.status === 404) return undefined
    if (!response.ok) throw new Error(`TCMB kur dosyası alınamadı: HTTP ${response.status}`)
    return parseTcmbXml(await response.text())
  }
}

function bulletinPath(date: string): string {
  const [y, m, d] = date.split('-')
  return `${y}${m}/${d}${m}${y}.xml`
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")

function element(block: string, name: string): string | undefined {
  const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(block)
  const value = m ? decode(m[1]!).trim() : ''
  return value === '' ? undefined : value
}

/** TCMB kur XML'ini okur. Bağımlılıksız, yalnızca bu dosyanın sabit yapısını tanır. */
export function parseTcmbXml(xml: string): TcmbBulletin {
  const header = /<Tarih_Date\b[^>]*\bTarih="(\d{2})\.(\d{2})\.(\d{4})"/.exec(xml)
  if (!header) throw new Error('TCMB kur dosyası tanınmadı: bülten tarihi yok')
  const date = `${header[3]}-${header[2]}-${header[1]}`
  const rates: TcmbRateInput[] = []
  for (const m of xml.matchAll(/<Currency\b[^>]*\bCurrencyCode="([A-Z]{3})"[^>]*>([\s\S]*?)<\/Currency>/g)) {
    const block = m[2]!
    const unit = Number(element(block, 'Unit') ?? '1')
    const entry: Record<string, string | number> = { currencyCode: m[1]!, unit }
    for (const [tag, key] of [
      ['ForexBuying', 'forexBuying'],
      ['ForexSelling', 'forexSelling'],
      ['BanknoteBuying', 'banknoteBuying'],
      ['BanknoteSelling', 'banknoteSelling'],
    ] as const) {
      const value = element(block, tag)
      if (value !== undefined) entry[key] = value
    }
    rates.push(entry as unknown as TcmbRateInput)
  }
  if (rates.length === 0) throw new Error('TCMB kur dosyasında kur yok')
  return { date, rates }
}
