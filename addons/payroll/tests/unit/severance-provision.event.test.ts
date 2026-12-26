/** Kıdem karşılığı olaylarının sözleşme testi */
import { describe, expect, it } from 'vitest'
import { parseSeveranceProvisionPostedV1 } from '../../contracts/events/severance-provision-posted.v1.ts'
import { parseSeveranceProvisionReversedV1 } from '../../contracts/events/severance-provision-reversed.v1.ts'

const posted = { provisionId: 'p', number: 'KK-2026-00001', month: '2026-01', date: '2026-01-31', costCenters: [{ costCenter: '', change: '-12.50' }] }
const reversed = { provisionId: 'p', number: 'KK-2026-00001', date: '2026-01-31', reason: 'Yanlış oran' }

describe('payroll.severance-provision olayları', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseSeveranceProvisionPostedV1(posted)).toEqual(posted)
    expect(parseSeveranceProvisionReversedV1(reversed)).toEqual(reversed)
  })
  it('eksik alanı reddeder', () => {
    expect(() => parseSeveranceProvisionPostedV1({ ...posted, date: '' })).toThrow()
    expect(() => parseSeveranceProvisionPostedV1({ ...posted, costCenters: [{ costCenter: 'A' }] })).toThrow()
    expect(() => parseSeveranceProvisionReversedV1({ ...reversed, reason: undefined })).toThrow()
  })
})
