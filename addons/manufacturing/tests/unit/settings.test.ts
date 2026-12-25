/** Üretim ayarları girdi doğrulaması (üreten: atlas make:settings). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSettingsInput, SETTINGS_DEFAULTS } from '../../application/settings.ts'

describe('manufacturing · ayarlar', () => {
  it('geçerli girdiyi kabul eder', () => {
    const r = new InputReader({ consumption: 'backflush', enforceSequence: true, overTolerance: '12,5', overheadRate: '12,5', makeToOrder: 'off', mrpHorizonDays: 3, mrpFreezeDays: 3, mrpLateSupplyDays: 3, mrpBuyLeadDays: 3, mrpProduceLeadDays: 3, mrpSafetyStock: true, mrpActions: true, mrpAdvanceMargin: 3, mrpPostponeMargin: 3, mrpNightly: true, shopfloorSignIn: 'user' })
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
