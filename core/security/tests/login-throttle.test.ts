import { describe, expect, it } from 'vitest'
import { TooManyRequestsError } from '@atlas/kernel'
import { FixedClock } from '@atlas/core-kernel'
import { LoginThrottle } from '../src/index.ts'

const setup = (overrides: Partial<ConstructorParameters<typeof LoginThrottle>[0]> = {}) => {
  const clock = new FixedClock('2026-12-16T12:00:00.000Z')
  const lockouts: unknown[] = []
  const throttle = new LoginThrottle({
    clock,
    accountFreeAttempts: 3,
    ipFreeAttempts: 5,
    baseLockMs: 1000,
    maxLockMs: 8000,
    windowMs: 60_000,
    onLockout: (e) => lockouts.push(e),
    ...overrides,
  })
  return { clock, throttle, lockouts }
}

const retryAfter = (fn: () => void): number => {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(TooManyRequestsError)
    return (error as TooManyRequestsError).retryAfterSeconds
  }
  return 0
}

describe('LoginThrottle (PDF 8.5 deneme sınırlama)', () => {
  it('hesap başına serbest denemeden sonra kilit süresi kademeli artar ve üst sınırda durur', () => {
    const { clock, throttle, lockouts } = setup()
    const attempt = { ip: '10.0.0.1', account: 'Ayse@Example.com' }
    for (let i = 0; i < 3; i++) {
      throttle.assertAllowed(attempt)
      throttle.recordFailure(attempt)
    }
    throttle.assertAllowed(attempt)
    throttle.recordFailure(attempt) // 4. başarısızlık → 1 sn
    expect(retryAfter(() => throttle.assertAllowed(attempt))).toBe(1)
    const waits: number[] = []
    for (let i = 0; i < 4; i++) {
      clock.advance(10_000)
      throttle.recordFailure(attempt)
      waits.push(retryAfter(() => throttle.assertAllowed(attempt)))
    }
    expect(waits).toEqual([2, 4, 8, 8])
    expect(lockouts[0]).toMatchObject({ key: 'account', subject: 'ayse@example.com', failures: 4, lockedForMs: 1000 })
  })

  it('kilit hesap adının büyük/küçük harfinden ve başka IP’den etkilenmez; mesaj hesabı ele vermez', () => {
    const { throttle } = setup()
    for (let i = 0; i < 4; i++) throttle.recordFailure({ ip: `10.0.0.${i}`, account: 'ayse@example.com' })
    expect(() => throttle.assertAllowed({ ip: '10.9.9.9', account: '  AYSE@example.com ' })).toThrow(TooManyRequestsError)
    try {
      throttle.assertAllowed({ ip: '10.9.9.9', account: 'ayse@example.com' })
    } catch (error) {
      expect((error as TooManyRequestsError).publicMessage).not.toMatch(/ayse|hesap/i)
    }
    // Başka hesap aynı IP'den denenebilir (IP sınırı daha geniş)
    expect(() => throttle.assertAllowed({ ip: '10.0.0.1', account: 'mehmet@example.com' })).not.toThrow()
  })

  it('IP sınırı hesaplar arası taramayı (spray) durdurur', () => {
    const { throttle, lockouts } = setup()
    for (let i = 0; i < 6; i++) throttle.recordFailure({ ip: '10.0.0.1', account: `kullanici${i}@example.com` })
    expect(() => throttle.assertAllowed({ ip: '10.0.0.1', account: 'yeni@example.com' })).toThrow(TooManyRequestsError)
    expect(lockouts).toContainEqual(expect.objectContaining({ key: 'ip', subject: '10.0.0.1' }))
  })

  it('başarılı giriş hesap sayacını sıfırlar; sayaçlar pencere dolunca unutulur', () => {
    const { clock, throttle } = setup()
    const attempt = { ip: '10.0.0.1', account: 'ayse@example.com' }
    for (let i = 0; i < 3; i++) throttle.recordFailure(attempt)
    throttle.recordSuccess(attempt)
    throttle.recordFailure(attempt)
    expect(() => throttle.assertAllowed(attempt)).not.toThrow()

    for (let i = 0; i < 3; i++) throttle.recordFailure({ ip: '10.0.0.2', account: 'zeynep@example.com' })
    clock.advance(60_000)
    throttle.recordFailure({ ip: '10.0.0.2', account: 'zeynep@example.com' })
    expect(() => throttle.assertAllowed({ ip: '10.0.0.2', account: 'zeynep@example.com' })).not.toThrow()
  })

  it('bellek sınırı en eski anahtarları atar', () => {
    const { throttle } = setup({ maxEntries: 10 })
    for (let i = 0; i < 20; i++) throttle.recordFailure({ ip: `10.0.1.${i}` })
    expect(throttle.size).toBe(10)
  })
})
