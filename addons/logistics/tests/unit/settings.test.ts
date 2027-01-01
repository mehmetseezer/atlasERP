/** Nakliye ayarları girdi doğrulaması (üreten: atlas make:settings). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSettingsInput, SETTINGS_DEFAULTS } from '../../application/settings.ts'

describe('logistics · ayarlar', () => {
  it('geçerli girdiyi kabul eder', () => {
    const r = new InputReader({ blockExpired: true, vatRate: 3, withholdingCode: 'Örnek nakliye tevkifat kodu', withholdSale: true, withholdPurchase: true })
    readSettingsInput(r)
    expect(r.issues).toEqual([])
  })

  it('varsayılanlar kaydedilebilir', () => {
    const r = new InputReader(SETTINGS_DEFAULTS)
    readSettingsInput(r)
    expect(r.issues).toEqual([])
    expect(SETTINGS_DEFAULTS.version).toBe(0)
  })
})
