/**
 * Atlas hata hiyerarşisi (PDF 3.4). Her hata sınıfı bir HTTP durum koduna ve
 * bir CLI çıkış koduna eşlenir. `publicMessage` istemciye gösterilebilir;
 * iç ayrıntılar `details` ve `cause` içinde kalır.
 */
import { __ } from './i18n.ts'
export type ErrorDetails = Readonly<Record<string, unknown>>

export abstract class AtlasError extends Error {
  abstract readonly code: string
  abstract readonly httpStatus: number
  abstract readonly exitCode: number
  readonly details: ErrorDetails

  constructor(message: string, options: { details?: ErrorDetails; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = new.target.name
    this.details = options.details ?? {}
  }

  /** İstemciye gösterilebilecek güvenli mesaj. Altyapı hataları ayrıntı sızdırmaz. */
  get publicMessage(): string {
    return this.message
  }
}

export class DomainError extends AtlasError {
  readonly code: string = 'DOMAIN_RULE_VIOLATION'
  readonly httpStatus: number = 409
  readonly exitCode: number = 3
}

export interface ValidationIssue {
  readonly path: string
  readonly message: string
}

export class ValidationError extends AtlasError {
  readonly code: string = 'VALIDATION_FAILED'
  readonly httpStatus: number = 422
  readonly exitCode: number = 2
  readonly issues: readonly ValidationIssue[]

  constructor(message: string, issues: readonly ValidationIssue[] = [], options: { cause?: unknown } = {}) {
    super(message, { details: { issues }, cause: options.cause })
    this.issues = issues
  }
}

export class AuthenticationError extends AtlasError {
  readonly code: string = 'UNAUTHENTICATED'
  readonly httpStatus: number = 401
  readonly exitCode: number = 4
}

export class AuthorizationError extends AtlasError {
  readonly code: string = 'FORBIDDEN'
  readonly httpStatus: number = 403
  readonly exitCode: number = 5
}

export class NotFoundError extends AtlasError {
  readonly code: string = 'NOT_FOUND'
  readonly httpStatus: number = 404
  readonly exitCode: number = 6
}

export class ConflictError extends AtlasError {
  readonly code: string = 'CONFLICT'
  readonly httpStatus: number = 409
  readonly exitCode: number = 7
}

/**
 * Optimistic concurrency çakışması (PDF 7.3, 11.3): kayıt okunduktan sonra
 * başka bir işlem tarafından değiştirilmiş. İstemci güncel veriyi yeniden okumalı.
 */
export class ConcurrencyError extends ConflictError {
  override readonly code: string = 'CONCURRENCY_CONFLICT'
}

export class InfrastructureError extends AtlasError {
  readonly code: string = 'INFRASTRUCTURE_FAILURE'
  readonly httpStatus: number = 500
  readonly exitCode: number = 10

  override get publicMessage(): string {
    return __('Beklenmeyen bir altyapı hatası oluştu.')
  }
}

/**
 * Geçici kapasite sorunu (503): istek daha sonra tekrarlanabilir. Örnek: yazma
 * kilidi süre içinde alınamadı. `retryAfterSeconds` HTTP Retry-After başlığına yazılır.
 */
export class ServiceUnavailableError extends AtlasError {
  readonly code: string = 'SERVICE_UNAVAILABLE'
  readonly httpStatus: number = 503
  readonly exitCode: number = 11
  readonly retryAfterSeconds: number | undefined

  constructor(message: string, options: { details?: ErrorDetails; cause?: unknown; retryAfterSeconds?: number } = {}) {
    super(message, options)
    this.retryAfterSeconds = options.retryAfterSeconds
  }

  override get publicMessage(): string {
    return __('Sistem şu anda yoğun; lütfen biraz sonra tekrar deneyin.')
  }
}

/** İstek ya da deneme sınırı aşıldı (429). `retryAfterSeconds` HTTP Retry-After başlığına yazılır. */
export class TooManyRequestsError extends AtlasError {
  readonly code: string = 'TOO_MANY_REQUESTS'
  readonly httpStatus: number = 429
  readonly exitCode: number = 12
  readonly retryAfterSeconds: number

  constructor(message: string, options: { details?: ErrorDetails; retryAfterSeconds: number }) {
    super(message, { ...(options.details ? { details: options.details } : {}) })
    this.retryAfterSeconds = options.retryAfterSeconds
  }

  override get publicMessage(): string {
    return __('Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar deneyin.')
  }
}

/** Company bağlamı gerektiren bir işlem bağlamsız çağrıldı (PDF 7.6). */
export class MissingCompanyContextError extends AtlasError {
  readonly code: string = 'MISSING_COMPANY_CONTEXT'
  readonly httpStatus: number = 403
  readonly exitCode: number = 5

  constructor(message = __('Bu işlem bir şirket bağlamı (companyId) gerektirir.')) {
    super(message)
  }
}

export function isAtlasError(value: unknown): value is AtlasError {
  return value instanceof AtlasError
}

/** Herhangi bir hatayı HTTP/CLI'ye eşlenebilir bir yapıya çevirir. */
export function describeError(error: unknown): {
  code: string
  httpStatus: number
  exitCode: number
  message: string
} {
  if (isAtlasError(error)) {
    return {
      code: error.code,
      httpStatus: error.httpStatus,
      exitCode: error.exitCode,
      message: error.publicMessage,
    }
  }
  return {
    code: 'INTERNAL_ERROR',
    httpStatus: 500,
    exitCode: 1,
    message: __('Beklenmeyen bir hata oluştu.'),
  }
}
