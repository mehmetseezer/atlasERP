import { describe, expect, it } from 'vitest'
import { previousBusinessDay } from '../../presentation/http/controllers/workspace.controller.ts'

describe('previousBusinessDay', () => {
  it('hafta sonunu atlar', () => {
    expect(previousBusinessDay('2026-12-21')).toBe('2026-12-18') // pazartesi → cuma
    expect(previousBusinessDay('2026-12-20')).toBe('2026-12-18') // pazar → cuma
    expect(previousBusinessDay('2026-12-17')).toBe('2026-12-16')
  })
})
