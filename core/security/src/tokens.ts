import { Token } from '@atlas/kernel'
import type { Authorizer, PermissionRegistry } from './authorization.ts'
import type { CompanyContextResolver, MembershipStore } from './company-context.ts'

export const SecurityTokens = {
  Memberships: new Token<MembershipStore>('security.memberships'),
  CompanyContext: new Token<CompanyContextResolver>('security.company-context'),
  Authorizer: new Token<Authorizer>('security.authorizer'),
  Permissions: new Token<PermissionRegistry>('security.permissions'),
} as const
