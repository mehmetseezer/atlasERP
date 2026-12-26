/** İnsan kaynakları ayarları girdi doğrulaması (üreten: atlas make:settings). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSettingsInput, SETTINGS_DEFAULTS } from '../../application/settings.ts'

describe('hr · ayarlar', () => {
  it('geçerli girdiyi kabul eder', () => {
    const r = new InputReader({ saturdayWorkday: true, sundayWorkday: true, allowAdvance: true, probationMonths: 3, accrualFrom: '2026-01-31', expensePaymentDays: 3 })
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
