/** Filo ayarları girdi doğrulaması (üreten: atlas make:settings). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSettingsInput, SETTINGS_DEFAULTS } from '../../application/settings.ts'

describe('fleet · ayarlar', () => {
  it('geçerli girdiyi kabul eder', () => {
    const r = new InputReader({ reminderDays: 'Örnek hatırlatma günleri (virgülle)', requireFullTank: true, consumptionTolerance: 3, serviceLeadKm: 3, serviceLeadDays: 3, openMtv: true, cardColumns: 'auto', costCenter: 'department', vatRate: 3 })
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
