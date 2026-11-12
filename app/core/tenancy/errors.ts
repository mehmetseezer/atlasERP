import { Exception } from '@adonisjs/core/exceptions'

export class TenantError extends Exception {
  static status = 400
  static code = 'E_TENANT_ERROR'
}

export class TenantNotFoundError extends TenantError {
  static status = 404
  static code = 'E_TENANT_NOT_FOUND'

  constructor(identifier: string) {
    super(`'${identifier}' kimlikli kiracı (tenant) bulunamadı.`, {
      status: 404,
      code: 'E_TENANT_NOT_FOUND',
    })
  }
}

export class TenantSuspendedError extends TenantError {
  static status = 403
  static code = 'E_TENANT_SUSPENDED'

  constructor(tenantName: string, reason?: string) {
    const detail = reason ? ` Sebep: ${reason}` : ''
    super(
      `'${tenantName}' kurumsal hesabı askıya alınmıştır.${detail} Lütfen sistem yöneticiniz veya Atlas destek ekibi ile iletişime geçiniz.`,
      {
        status: 403,
        code: 'E_TENANT_SUSPENDED',
      }
    )
  }
}

export class TenantTrialExpiredError extends TenantError {
  static status = 402
  static code = 'E_TENANT_TRIAL_EXPIRED'

  constructor(tenantName: string) {
    super(
      `'${tenantName}' hesabınızın ücretsiz deneme süresi sona ermiştir. Sistemi kullanmaya devam etmek için lütfen bir abonelik planı seçiniz.`,
      {
        status: 402,
        code: 'E_TENANT_TRIAL_EXPIRED',
      }
    )
  }
}

export class TenantCrossAccessViolationError extends TenantError {
  static status = 403
  static code = 'E_TENANT_ACCESS_DENIED'

  constructor(tenantId: number | string, resourceId: string | number) {
    super(
      `Bu kiracı (Tenant: ${tenantId}) talep edilen kaynağa (${resourceId}) erişim yetkisine sahip değildir.`,
      {
        status: 403,
        code: 'E_TENANT_ACCESS_DENIED',
      }
    )
  }
}

