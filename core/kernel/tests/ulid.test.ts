import { describe, expect, it } from 'vitest'
import { isUlid } from '@atlas/kernel'
import { FixedClock, UlidGenerator } from '../src/index.ts'

describe('UlidGenerator', () => {
  it('aynı milisaniyede bile monoton artan geçerli ULID üretir', () => {
    const ids = new UlidGenerator(new FixedClock())
    const list = Array.from({ length: 1000 }, () => ids.next())
    expect(list.every(isUlid)).toBe(true)
    expect([...list].sort()).toEqual(list)
    expect(new Set(list).size).toBe(list.length)
  })
})
