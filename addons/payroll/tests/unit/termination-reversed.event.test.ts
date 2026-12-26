/** payroll.termination-reversed.v1 sözleşme testi. */
import { describe, expect, it } from 'vitest'
import { parseTerminationReversedV1 } from '../../contracts/events/termination-reversed.v1.ts'

const VALID = { terminationId: 'cikis-1', number: 'CK-2026-00001', lastDay: '2026-03-14', reason: 'Kıdem hakkı yok' }

describe('payroll.termination-reversed.v1', () => {
  it('geçerli yükü olduğu gibi döner, eksik alanı reddeder', () => {
    expect(parseTerminationReversedV1(VALID)).toEqual(VALID)
    expect(() => parseTerminationReversedV1({ ...VALID, reason: '' })).toThrow('reason')
  })
})
