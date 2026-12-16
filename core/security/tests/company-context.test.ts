import { describe, expect, it } from 'vitest'
import { AuthenticationError, AuthorizationError, SYSTEM_PRINCIPAL, userPrincipal } from '@atlas/kernel'
import { ExecutionContext } from '@atlas/core-kernel'
import { CompanyContextResolver, InMemoryMembershipStore, PermissionRegistry, PrincipalPermissionAuthorizer } from '../src/index.ts'

describe('CompanyContextResolver', () => {
  const context = new ExecutionContext()
  const memberships = new InMemoryMembershipStore().grant('u-1', 'A', 'B')
  const resolver = new CompanyContextResolver({ memberships, context })
  const user = userPrincipal('u-1')

  it('üyesi olunan şirketi bağlama yazar; şirket verilmezse varsayılanı seçer', async () => {
    await resolver.runAs({ principal: user, companyId: 'B' }, () => {
      expect(context.requireCompanyId()).toBe('B')
      expect(context.requirePrincipal().id).toBe('u-1')
    })
    expect(await resolver.resolve(user, undefined)).toBe('A')
  })

  it('üye olunmayan şirket 403, principal yoksa 401', async () => {
    await expect(resolver.resolve(user, 'C')).rejects.toBeInstanceOf(AuthorizationError)
    await expect(resolver.resolve(undefined, 'A')).rejects.toBeInstanceOf(AuthenticationError)
    await expect(resolver.resolve(userPrincipal('u-2'), undefined)).rejects.toBeInstanceOf(AuthorizationError)
  })
})

describe('PermissionRegistry ve Authorizer', () => {
  it('modül önekini ve adlandırmayı zorlar, çakışmayı reddeder', () => {
    const registry = new PermissionRegistry()
    registry.define({ name: 'sales.order.confirm', owner: 'sales' })
    expect(() => registry.define({ name: 'sales.order.confirm', owner: 'sales' })).toThrow(/zaten/)
    expect(() => registry.define({ name: 'stock.move.create', owner: 'sales' })).toThrow(/önekiyle/)
    expect(() => registry.define({ name: 'sales.confirm', owner: 'sales' })).toThrow(/Geçersiz/)
    registry.removeOwner('sales')
    expect(registry.list()).toEqual([])
  })

  it('varsayılan olarak reddeder', () => {
    const authz = new PrincipalPermissionAuthorizer()
    expect(authz.can(userPrincipal('u'), 'sales.order.read')).toBe(false)
    expect(authz.can(userPrincipal('u', { permissions: ['sales.order.read'] }), 'sales.order.read')).toBe(true)
    expect(authz.can(SYSTEM_PRINCIPAL, 'sales.order.read')).toBe(true)
  })
})
