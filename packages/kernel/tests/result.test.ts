import { describe, expect, it } from 'vitest'
import { err, ok } from '../src/index.ts'

describe('Result', () => {
  it('ok ve err ayrışır', () => {
    expect(ok(1)).toEqual({ ok: true, value: 1 })
    expect(err('x')).toEqual({ ok: false, error: 'x' })
  })
})
