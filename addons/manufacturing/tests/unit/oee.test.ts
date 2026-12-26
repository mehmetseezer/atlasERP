import { describe, expect, it } from 'vitest'
import { oee, plannedTime } from '../../domain/oee.ts'

// 2027-01-04 pazartesi; sekiz saatlik beş günlük hafta
const center = { capacity: 48_000n, week: 'five' as const }
const HOUR = 6_000n
const time = (stops: Parameters<typeof plannedTime>[4], from = '2027-01-04', to = '2027-01-10') => plannedTime(center, from, to, new Map(), stops)

describe('OEE', () => {
  it('planlı süre takvimden gelir; duruş günün kapasitesini aşmaz, hafta sonu sayılmaz', () => {
    expect(time([]).capacity).toBe(40n * HOUR)
    // Cuma 10:00 – pazartesi: cuma 8 saatle sınırlı, cumartesi ve pazar boş
    expect(time([{ kind: 'down', from: '2027-01-08T07:00:00.000Z', to: '2027-01-11T05:00:00.000Z' }]).breakdown).toBe(8n * HOUR)
    expect(time([{ kind: 'down', from: '2027-01-05T07:00:00.000Z', to: '2027-01-05T09:30:00.000Z' }]).breakdown).toBe(15_000n)
    expect(plannedTime(center, '2027-01-04', '2027-01-05', new Map([['2027-01-05', 'half']]), []).capacity).toBe(12n * HOUR)
  })
  it('gün Türkiye saatiyle başlar', () => {
    // UTC 21:00–22:00, yerelde ertesi günün ilk saati
    const stop = [{ kind: 'down' as const, from: '2027-01-04T21:00:00.000Z', to: '2027-01-04T22:00:00.000Z' }]
    expect(time(stop, '2027-01-04', '2027-01-04').breakdown).toBe(0n)
    expect(time(stop, '2027-01-05', '2027-01-05').breakdown).toBe(HOUR)
  })
  it('üç oranın çarpımıdır; bakım planlı süreden düşer', () => {
    const planned = time([
      { kind: 'maintenance', from: '2027-01-04T05:00:00.000Z', to: '2027-01-04T21:00:00.000Z' },
      { kind: 'down', from: '2027-01-05T05:00:00.000Z', to: '2027-01-05T13:00:00.000Z' },
    ])
    expect(planned).toEqual({ capacity: 40n * HOUR, maintenance: 8n * HOUR, breakdown: 8n * HOUR })
    // 24/32 × 18/20 × 95/100
    expect(oee(planned, { standard: 18n * HOUR, actual: 20n * HOUR, good: 95_000n, scrap: 5_000n })).toEqual({ availability: 7_500n, performance: 9_000n, quality: 9_500n, oee: 6_413n, utilization: 6_250n })
  })
  it('operasyon yoksa OEE bilinmez', () => {
    expect(oee(time([]), { standard: 0n, actual: 0n, good: 0n, scrap: 0n })).toEqual({ availability: 10_000n, performance: null, quality: null, oee: null, utilization: 0n })
  })
})
