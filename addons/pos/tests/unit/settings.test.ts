/** Perakende ayarları girdi doğrulaması (üreten: atlas make:settings). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSettingsInput, SETTINGS_DEFAULTS } from '../../application/settings.ts'

describe('pos · ayarlar', () => {
  it('geçerli girdiyi kabul eder', () => {
    const r = new InputReader({ stockTiming: 'immediate', allowNegativeStock: true, discountLimit: '12,5', differenceLimit: '12,5', returnWithoutReceipt: true, offlineHours: 3, postInvoice: true })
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
