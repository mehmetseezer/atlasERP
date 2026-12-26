/** Proje ayarları girdi doğrulaması (üreten: atlas make:settings). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSettingsInput, SETTINGS_DEFAULTS } from '../../application/settings.ts'

describe('project · ayarlar', () => {
  it('geçerli girdiyi kabul eder', () => {
    const r = new InputReader({ timeUnit: '15', dailyLimit: '12,5', requireApproval: true, budgetAlert: 3, linkRule: 'block', weeklyHours: 3, projectFromOrder: true })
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
