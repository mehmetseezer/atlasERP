import { Token } from '@atlas/kernel'
import type { Authorizer, PermissionRegistry } from './authorization.ts'
import type { AuditService } from './audit.ts'
import type { FieldCipher } from './field-cipher.ts'
import type { SecretStore } from './secret-store.ts'
import type { CompanyContextResolver, MembershipStore } from './company-context.ts'
import type { IdentityStore } from './identity.ts'
import type { LoginThrottle } from './login-throttle.ts'
import type { SqliteSessionStore } from './session-store.ts'
import type { CredentialStore } from './credentials.ts'
import type { IdentityBridge } from './identity-bridge.ts'
import type { ApiTokenStore } from './api-tokens.ts'

export const SecurityTokens = {
  Memberships: new Token<MembershipStore>('security.memberships'),
  CompanyContext: new Token<CompanyContextResolver>('security.company-context'),
  Authorizer: new Token<Authorizer>('security.authorizer'),
  Permissions: new Token<PermissionRegistry>('security.permissions'),
  Identities: new Token<IdentityStore>('security.identities'),
  Sessions: new Token<SqliteSessionStore>('security.sessions'),
  LoginThrottle: new Token<LoginThrottle>('security.login-throttle'),
  Audit: new Token<AuditService>('security.audit'),
  Cipher: new Token<FieldCipher>('security.cipher'),
  Secrets: new Token<SecretStore>('security.secrets'),
  Credentials: new Token<CredentialStore>('security.credentials'),
  IdentityBridge: new Token<IdentityBridge>('security.identity-bridge'),
  ApiTokens: new Token<ApiTokenStore>('security.api-tokens'),
} as const
