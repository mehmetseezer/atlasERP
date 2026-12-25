/** assets.depreciation-posted.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseDepreciationPostedV1 } from '../../contracts/events/depreciation-posted.v1.ts'

const PAYLOAD = { period: '2026-01', sourceType: 'run', sourceId: 'c1', total: '2000.00', lines: [{ assetId: 'k1', classId: 's1', costCenter: '', amount: '2000.00' }] }

describe('assets.depreciation-posted.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseDepreciationPostedV1(PAYLOAD)).toEqual(PAYLOAD)
  })

  it('tutarı eksik satırı reddeder', () => {
    expect(() => parseDepreciationPostedV1({ ...PAYLOAD, lines: [{ assetId: 'k1', classId: 's1' }] })).toThrow(/lines\[0\]/)
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseDepreciationPostedV1({ ...PAYLOAD, period: undefined })).toThrow()
  })
})
