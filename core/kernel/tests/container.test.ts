import { describe, expect, it } from 'vitest'
import { ConflictError, NotFoundError } from '@atlas/kernel'
import { Container, Token } from '../src/index.ts'

describe('Container', () => {
  const Greeting = new Token<string>('test.greeting')
  const Counter = new Token<{ n: number }>('test.counter')

  it('token ile kayıt ve çözümleme yapar; string anahtar kabul etmez', () => {
    const c = new Container()
    c.register(Greeting, { useValue: 'merhaba' })
    expect(c.resolve(Greeting)).toBe('merhaba')
    expect(() => c.register('x' as unknown as Token<string>, { useValue: 'y' })).toThrow(/Token/)
  })

  it('aynı token iki kez kaydedilemez', () => {
    const c = new Container()
    c.register(Greeting, { useValue: 'a' })
    expect(() => c.register(Greeting, { useValue: 'b' }, 'sales')).toThrow(ConflictError)
  })

  it('singleton ve transient yaşam süreleri', () => {
    const c = new Container()
    let created = 0
    c.register(Counter, { useFactory: () => ({ n: ++created }) })
    expect(c.resolve(Counter)).toBe(c.resolve(Counter))
    const t = new Container()
    t.register(Counter, { useFactory: () => ({ n: ++created }), lifetime: 'transient' })
    expect(t.resolve(Counter)).not.toBe(t.resolve(Counter))
  })

  it('modül scope’u kökü görür, kök scope’un özel kayıtlarını görmez; sahip bazlı geri alma', () => {
    const root = new Container()
    const scope = root.createScope('example')
    scope.register(Greeting, { useValue: 'özel' })
    root.register(Counter, { useValue: { n: 1 } }, 'example')
    expect(scope.resolve(Counter)).toEqual({ n: 1 })
    expect(root.has(Greeting)).toBe(false)
    expect(() => root.resolve(Greeting)).toThrow(NotFoundError)
    expect(root.ownerOf(Counter)).toBe('example')
    expect(root.unregisterOwner('example')).toBe(1)
    expect(root.has(Counter)).toBe(false)
  })

  it('döngüsel fabrika bağımlılığını yakalar', () => {
    const A = new Token<unknown>('a')
    const B = new Token<unknown>('b')
    const c = new Container()
    c.register(A, { useFactory: (r) => r.resolve(B) })
    c.register(B, { useFactory: (r) => r.resolve(A) })
    expect(() => c.resolve(A)).toThrow(/döngüsel/)
  })
})
