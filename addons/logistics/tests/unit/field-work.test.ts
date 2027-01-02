import { describe, expect, it } from 'vitest'
import { overlaps, peakWeight } from '../../domain/load.ts'
import { score } from '../../domain/scorecard.ts'

describe('Sefer yükü', () => {
  it('aynı gün araçta olan yükler toplanır, indirilen yerini dönüş yüküne bırakır', () => {
    const job = (loadOn: string, unloadOn: string | null, weightKg: string | null) => ({ loadOn, unloadOn, weightKg })
    expect(peakWeight([])).toBe(0)
    expect(peakWeight([job('2027-01-01', '2027-01-03', '10000'), job('2027-01-02', '2027-01-03', '8000')])).toBe(18000)
    expect(peakWeight([job('2027-01-01', '2027-01-02', '20000'), job('2027-01-02', '2027-01-03', '15000')])).toBe(20000)
    expect(peakWeight([job('2027-01-01', null, '5000'), job('2027-01-01', null, null)])).toBe(5000)
  })
  it('yoldaki sefer bitiş günü geçse de sürer', () => {
    const trip = (status: string, departsOn: string, returnsOn: string | null) => ({ status, departsOn, returnsOn })
    const next = trip('planned', '2027-01-05', null)
    expect(overlaps(trip('planned', '2027-01-01', '2027-01-04'), next, '2027-01-05')).toBe(false)
    expect(overlaps(trip('on_road', '2027-01-01', '2027-01-04'), next, '2027-01-05')).toBe(true)
  })
})

describe('Nakliyeci karnesi', () => {
  it('zamanında oranı yalnızca günü yazılmış teslimatlardan çıkar', () => {
    const job = (unloadOn: string | null, deliveredOn: string, problem = false) => ({ unloadOn, deliveredOn, problem })
    expect(score([job('2027-01-02', '2027-01-02'), job('2027-01-02', '2027-01-03', true), job(null, '2027-01-09')])).toEqual({ deliveries: 3, onTimePercent: 50, problems: 1 })
    expect(score([job(null, '2027-01-09')]).onTimePercent).toBeNull()
  })
})
