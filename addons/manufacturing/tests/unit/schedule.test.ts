import { describe, expect, it } from 'vitest'
import { dayCapacity, schedule, type Holidays, type ScheduleStep } from '../../domain/schedule.ts'

// 2027-01-04 pazartesi
const none: Holidays = new Map()
const eight = { capacity: 48_000n, week: 'five' as const }
const hours = (h: number) => BigInt(Math.round(h * 6000))
const step = (sequence: number, h: number, over: Partial<ScheduleStep> = {}, holidays = none): ScheduleStep => ({
  sequence,
  minutes: hours(h),
  capacity: (d) => dayCapacity(eight, d, holidays),
  ...over,
})
const text = (request: Parameters<typeof schedule>[0]) => schedule(request)?.map((s) => s.days.map((d) => `${d.date.slice(8)}:${Number(d.minutes) / 6000}`).join(' '))

describe('çizelge', () => {
  it('ileriye yerleştirir; sonraki operasyon günün kalanından başlar', () => {
    expect(text({ steps: [step(1, 12), step(2, 6)], start: '2027-01-04', today: '2027-01-01' })).toEqual(['04:8 05:4', '05:4 06:2'])
  })
  it('hafta sonu ve tatili atlar, yarım günde yarım kapasite kullanır', () => {
    const holidays: Holidays = new Map([['2027-01-11', 'full'], ['2027-01-12', 'half']])
    expect(text({ steps: [step(1, 14, {}, holidays)], start: '2027-01-08', today: '2027-01-01' })).toEqual(['08:8 12:4 13:2'])
  })
  it('çalışma haftası 6 ve 7 gün olabilir', () => {
    expect(dayCapacity({ capacity: 6000n, week: 'six' }, '2027-01-09', none)).toBe(6000n)
    expect(dayCapacity({ capacity: 6000n, week: 'six' }, '2027-01-10', none)).toBe(0n)
    expect(dayCapacity({ capacity: 0n, week: 'seven' }, '2027-01-10', none)).toBe(48_000n)
  })
  it('yalnız termin varsa terminden geriye başlar; geçmişe düşen iş bugüne taşınır', () => {
    expect(text({ steps: [step(1, 8), step(2, 8)], end: '2027-01-06', today: '2027-01-01' })).toEqual(['05:8', '06:8'])
    expect(text({ steps: [step(1, 8), step(2, 8)], end: '2027-01-06', today: '2027-01-06' })).toEqual(['06:8', '07:8'])
    expect(text({ steps: [step(1, 8)], start: '2026-12-01', today: '2027-01-04' })).toEqual(['04:8'])
  })
  it('sabit gün uygulanır, sonrakiler kayar; önceki iş bitmeden gelirse uyarır', () => {
    const r = schedule({ steps: [step(1, 8), step(2, 4, { pinned: '2027-01-07' }), step(3, 2)], start: '2027-01-04', today: '2027-01-01' })!
    expect(r.map((s) => s.days[0]!.date)).toEqual(['2027-01-04', '2027-01-07', '2027-01-07'])
    const early = schedule({ steps: [step(1, 16), step(2, 4, { pinned: '2027-01-04' })], start: '2027-01-04', today: '2027-01-01' })!
    expect(early[1]).toMatchObject({ pushed: true, days: [{ date: '2027-01-06' }] })
  })
  it('fason takvim günüyle sürer, sonraki operasyon ertesi gün başlar', () => {
    expect(text({ steps: [step(1, 4), step(2, 0, { leadDays: 3 }), step(3, 1)], start: '2027-01-04', today: '2027-01-01' })).toEqual(['04:4', '05:0 06:0 07:0', '08:1'])
  })
  it('tarihsiz iş emri çizelgelenmez, sabit günü olan çizelgelenir', () => {
    expect(schedule({ steps: [step(1, 1)], today: '2027-01-04' })).toBeUndefined()
    expect(text({ steps: [step(1, 1, { pinned: '2027-01-05' })], today: '2027-01-04' })).toEqual(['05:1'])
  })
})
