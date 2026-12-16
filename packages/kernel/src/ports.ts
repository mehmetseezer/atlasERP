/** Saat portu. Domain ve application katmanı zamanı yalnızca bu port üzerinden okur. */
export interface Clock {
  now(): Date
}

/** Kimlik üretici portu. */
export interface IdGenerator {
  next(): string
}

/**
 * İşlemi başlatan kimlik (PDF 3.4 Execution Context: principal; alanlar PDF 8.5).
 *
 * `id`, principal'ın kararlı anahtarıdır (kullanıcıda userId, serviste servis
 * kimliği, sistemde 'system'): üyelik, audit ve log bu alanı kullanır.
 * `permissions`, Aşama 6'da Base rolleri gelene kadar kullanılan geçici
 * etkin izin listesidir (PDF 8.6: etkin izin = rol izinleri ∩ token ability'leri).
 */
export interface Principal {
  readonly id: string
  /** Service/system principal için null. */
  readonly userId: string | null
  readonly kind: 'user' | 'service' | 'system'
  readonly authMethod: 'session' | 'token' | 'internal'
  /** MFA kancası: ilk sürümde hep 0. */
  readonly mfaLevel: 0 | 1 | 2
  readonly tokenAbilities?: readonly string[]
  /** Arka plan işinde asıl aktör. */
  readonly onBehalfOf?: string
  readonly permissions?: readonly string[]
}

export function userPrincipal(
  userId: string,
  options: { authMethod?: 'session' | 'token'; permissions?: readonly string[]; tokenAbilities?: readonly string[] } = {}
): Principal {
  return Object.freeze({
    id: userId,
    userId,
    kind: 'user' as const,
    authMethod: options.authMethod ?? 'session',
    mfaLevel: 0 as const,
    ...(options.permissions ? { permissions: Object.freeze([...options.permissions]) } : {}),
    ...(options.tokenAbilities ? { tokenAbilities: Object.freeze([...options.tokenAbilities]) } : {}),
  })
}

export function servicePrincipal(
  serviceId: string,
  options: { permissions?: readonly string[]; onBehalfOf?: string } = {}
): Principal {
  return Object.freeze({
    id: serviceId,
    userId: null,
    kind: 'service' as const,
    authMethod: 'internal' as const,
    mfaLevel: 0 as const,
    ...(options.permissions ? { permissions: Object.freeze([...options.permissions]) } : {}),
    ...(options.onBehalfOf ? { onBehalfOf: options.onBehalfOf } : {}),
  })
}

export const SYSTEM_PRINCIPAL: Principal = Object.freeze({
  id: 'system',
  userId: null,
  kind: 'system',
  authMethod: 'internal',
  mfaLevel: 0,
})
