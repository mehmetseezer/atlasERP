import { describe, expect, it } from 'vitest'
import { addWork, alertsOf, DEFAULT_HOURS, pickPolicy, weekdays, workBetween, type Clock, type WorkDay } from '../../domain/sla.ts'

const at = (text: string) => Date.parse(`${text}:00+03:00`)
const HOUR = 3_600_000
/** 6 Mart 2026 cuma */
const WEEK = weekdays('2026-03-06', '2026-03-13')

describe('helpdesk · SLA saati', () => {
  it('kabul 1: cuma 17.30 + 4 mesai saati = pazartesi 12.30', () => {
    expect(addWork(at('2026-03-06T17:30'), 4 * HOUR, WEEK, DEFAULT_HOURS)).toEqual({ at: at('2026-03-09T12:30') })
  })

  it('mesai öncesi ve sonrası açılan bilet mesai başında işler', () => {
    expect(addWork(at('2026-03-06T07:00'), HOUR, WEEK, DEFAULT_HOURS)).toEqual({ at: at('2026-03-06T10:00') })
    expect(addWork(at('2026-03-06T20:00'), HOUR, WEEK, DEFAULT_HOURS)).toEqual({ at: at('2026-03-09T10:00') })
  })

  it('tatilde saat işlemez, yarım gün 13.00te biter, günler yetmezse kalan döner', () => {
    const days: WorkDay[] = [{ date: '2026-10-28', work: 50 }, { date: '2026-10-29', work: 0 }, { date: '2026-10-30', work: 100 }]
    expect(addWork(at('2026-10-28T12:00'), 2 * HOUR, days, DEFAULT_HOURS)).toEqual({ at: at('2026-10-30T10:00') })
    expect(addWork(at('2026-10-28T12:00'), 12 * HOUR, days, DEFAULT_HOURS)).toEqual({ left: 2 * HOUR })
  })

  it('kabul 2: beklemede geçen mesai süresi hedefe eklenir', () => {
    const paused = workBetween(at('2026-03-06T17:00'), at('2026-03-09T11:00'), WEEK, DEFAULT_HOURS)
    expect(paused).toBe(3 * HOUR)
    expect(addWork(at('2026-03-06T16:00'), 4 * HOUR + paused, WEEK, DEFAULT_HOURS)).toEqual({ at: at('2026-03-09T14:00') })
  })

  it('koşulu en çok uyan politika seçilir', () => {
    const p = (id: string, priority: string | null, category_id: string | null = null) => ({ id, priority, category_id, partner_group_id: null })
    const all = [p('genel', null), p('acil', 'urgent'), p('acil-ariza', 'urgent', 'ariza')]
    const pick = (priority: string, category: string | null) => pickPolicy(all, { priority, category_id: category, partner_group_id: 'vip' })?.id
    expect([pick('low', null), pick('urgent', null), pick('urgent', 'ariza')]).toEqual(['genel', 'acil', 'acil-ariza'])
    expect(pickPolicy([p('acil', 'urgent')], { priority: 'low', category_id: null, partner_group_id: null })).toBeUndefined()
  })

  it('uyarı %80de bir kez, aşım bir kez; duraklayan ve yanıtlanan hedef uyarmaz', () => {
    const clock: Clock = {
      first_response_due: '2026-03-09T10:00', first_response_warn_at: '2026-03-09T09:00', first_responded_at: null, first_response_warned: 0, first_response_breached: 0,
      resolution_due: null, resolution_warn_at: null, resolved_at: null, resolution_warned: 0, resolution_breached: 0, paused_at: null,
    }
    const kinds = (over: Partial<Clock>, now: string) => alertsOf({ ...clock, ...over }, now).map((a) => a.kind)
    expect(kinds({}, '2026-03-09T08:59')).toEqual([])
    expect(kinds({}, '2026-03-09T09:00')).toEqual(['warning'])
    expect(kinds({ first_response_warned: 1 }, '2026-03-09T09:30')).toEqual([])
    expect(kinds({}, '2026-03-09T10:01')).toEqual(['breach'])
    expect(kinds({ first_response_breached: 1 }, '2026-03-09T10:01')).toEqual([])
    expect(kinds({ paused_at: '2026-03-09T08:00' }, '2026-03-09T10:01')).toEqual([])
    expect(kinds({ first_responded_at: '2026-03-09T09:00' }, '2026-03-09T10:01')).toEqual([])
  })
})
