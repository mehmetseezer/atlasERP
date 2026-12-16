import { describe, expect, it } from 'vitest'
import { AuthenticationError, InfrastructureError, MissingCompanyContextError } from '@atlas/kernel'
import { ExecutionContext, FixedClock } from '../src/index.ts'

describe('ExecutionContext', () => {
  it('bağlamı async sınırlar boyunca taşır ve eşzamanlı istekleri karıştırmaz', async () => {
    const ctx = new ExecutionContext()
    const seen: string[] = []
    const request = (companyId: string, delay: number) =>
      ctx.run({ companyId, correlationId: `req-${companyId}` }, async () => {
        await new Promise((r) => setTimeout(r, delay))
        await Promise.resolve()
        seen.push(`${ctx.get().correlationId}:${ctx.requireCompanyId()}`)
      })
    await Promise.all([request('A', 15), request('B', 1), request('C', 5)])
    expect(seen.sort()).toEqual(['req-A:A', 'req-B:B', 'req-C:C'])
  })

  it('bağlam dışında çalışmayı ve şirketsiz veri erişimini reddeder', () => {
    const ctx = new ExecutionContext()
    expect(() => ctx.get()).toThrow(InfrastructureError)
    expect(() => ctx.requireCompanyId()).toThrow(MissingCompanyContextError)
    ctx.run({}, () => {
      expect(() => ctx.requireCompanyId()).toThrow(MissingCompanyContextError)
      expect(() => ctx.requirePrincipal()).toThrow(AuthenticationError)
    })
  })

  it('fork üst bağlamı genişletir, üst bağlamı değiştirmez; correlationId üretilir', () => {
    const clock = new FixedClock('2026-05-01T10:00:00Z')
    const ctx = new ExecutionContext({ clock })
    ctx.run({ companyId: 'A' }, () => {
      const parent = ctx.get()
      expect(parent.correlationId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
      expect(parent.locale).toBe('tr-TR')
      ctx.fork({ companyId: 'B' }, () => {
        expect(ctx.get().companyId).toBe('B')
        expect(ctx.get().correlationId).toBe(parent.correlationId)
      })
      expect(ctx.get().companyId).toBe('A')
      expect(ctx.now().toISOString()).toBe('2026-05-01T10:00:00.000Z')
    })
  })
})
