import { describe, expect, it } from 'vitest'
import { userPrincipal, type Principal } from '@atlas/kernel'
import type { IdentityProvider } from '@atlas/sdk'
import { InMemoryIdentityStore, InMemoryMembershipStore, IdentityBridge, checkPassword, hashPassword, needsRehash, verifyPassword } from '../src/index.ts'

const FAST = { memory: 64, passes: 1, parallelism: 1 }

describe('parola özeti', () => {
  it('Argon2id özeti doğrular; yanlış parola ve bozuk özet reddedilir; zayıf parametre yeniden özetlenir', async () => {
    const hash = await hashPassword('Uzun-Parola-2026', FAST)
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=64,t=1,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/)
    expect(needsRehash(hash)).toBe(true)
    expect(needsRehash(await hashPassword('Uzun-Parola-2026'))).toBe(false)
    expect(await verifyPassword('Uzun-Parola-2026', hash)).toBe(true)
    expect(await verifyPassword('uzun-parola-2026', hash)).toBe(false)
    expect(await verifyPassword('Uzun-Parola-2026', 'md5$abc')).toBe(false)
    expect(await verifyPassword('x', '$argon2id$v=19$m=99999999,t=2,p=1$YWFhYWFhYWFhYWFhYWFhYQ$YWFhYWFhYWFhYWFhYWFhYQ')).toBe(false)
    expect(await hashPassword('Uzun-Parola-2026', FAST)).not.toBe(hash)
  })

  it('parola kuralı: uzunluk, boşluk, yaygın parola, e-posta', () => {
    expect(checkPassword('kisa').map((i) => i.message)).toContain('en az 12 karakter olmalı')
    expect(checkPassword('Galatasaray1905!').map((i) => i.message)).toEqual(['çok yaygın bir parola; tahmin edilmesi kolay'])
    expect(checkPassword('123456789012').map((i) => i.message)).toEqual(['çok yaygın bir parola; tahmin edilmesi kolay'])
    expect(checkPassword('aaaaaaaaaaaaa').map((i) => i.message)).toEqual(['çok yaygın bir parola; tahmin edilmesi kolay'])
    expect(checkPassword('          ').map((i) => i.message)).toContain('yalnızca boşluktan oluşamaz')
    expect(checkPassword('mehmet-2026-guclu', { email: 'Mehmet@acme.test' }).map((i) => i.message)).toEqual(['e-posta adresinizi içeremez'])
    expect(checkPassword('Gizli-Anahtar-2026', { email: 'mehmet@acme.test' })).toEqual([])
  })
})

describe('IdentityBridge', () => {
  const provider: IdentityProvider = {
    findUser: async (id) => (id === 'u1' ? { id, name: 'Ayşe', email: 'a@x.test', isActive: true } : id === 'u2' ? { id, name: 'Pasif', email: 'p@x.test', isActive: false } : undefined),
    findUserByEmail: async () => undefined,
    companiesOf: async (id) => (id === 'u1' ? [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }] : []),
    isMember: async (id, c) => id === 'u1' && (c === 'A' || c === 'B'),
    permissionsOf: async (_id, c) => (c === 'A' ? ['m.r.read', 'm.r.write'] : c === 'B' ? ['m.r.read'] : c === 'ADM' ? ['*'] : []),
    companies: async () => [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }],
  }
  const fallback = { identities: new InMemoryIdentityStore().add('mem', { permissions: ['m.r.read'] }), memberships: new InMemoryMembershipStore().grant('mem', 'X') }

  it('sağlayıcı yokken bellek içi depolara düşer', async () => {
    const bridge = new IdentityBridge({ fallback })
    const principal = (await bridge.findPrincipal('mem'))!
    expect(await bridge.can(principal, 'm.r.read', 'X')).toBe(true)
    expect(await bridge.defaultCompanyOf('mem')).toBe('X')
    expect(await bridge.companies()).toEqual([])
  })

  it('izin şirket bazındadır; pasif kullanıcı kimliksizdir; * bütün izinlerdir', async () => {
    const bridge = new IdentityBridge({ fallback })
    bridge.provide('base', provider)
    const u1 = (await bridge.findPrincipal('u1'))!
    expect(u1.permissions).toBeUndefined()
    expect(await bridge.can(u1, 'm.r.write', 'A')).toBe(true)
    expect(await bridge.can(u1, 'm.r.write', 'B')).toBe(false)
    expect(await bridge.can(u1, 'm.r.write')).toBe(false)
    expect(await bridge.can(u1, 'baska.modul.izin', 'ADM')).toBe(true)
    expect(await bridge.findPrincipal('u2')).toBeUndefined()
    expect(await bridge.defaultCompanyOf('u1')).toBe('A')
    expect(await bridge.companies()).toEqual(['A', 'B'])
  })

  it('tek sağlayıcı; açık verilen depolar her zaman önceliklidir; geliştirici bütün şirketlere üyedir', async () => {
    const bridge = new IdentityBridge({ fallback, dev: { userId: 'dev', companyId: 'dev-co', permissions: () => ['m.r.read'] } })
    bridge.provide('base', provider)
    expect(() => bridge.provide('other', provider)).toThrow(/zaten "base"/)
    expect(await bridge.isMember('dev', 'B')).toBe(true)
    expect(await bridge.defaultCompanyOf('dev')).toBe('A')
    const dev = (await bridge.findPrincipal('dev'))!
    expect(await bridge.can(dev, 'm.r.read', 'B')).toBe(true)

    const overridden = new IdentityBridge({ fallback, overrides: { memberships: new InMemoryMembershipStore().grant('u1', 'Z') } })
    overridden.provide('base', provider)
    expect(await overridden.isMember('u1', 'A')).toBe(false)
    expect(await overridden.isMember('u1', 'Z')).toBe(true)
    const system: Principal = { ...userPrincipal('s'), kind: 'system' }
    expect(await overridden.can(system, 'x.y.z')).toBe(true)
  })
})
