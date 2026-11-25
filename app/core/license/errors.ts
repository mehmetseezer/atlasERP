import { Exception } from '@adonisjs/core/exceptions'
import type { LicensePlan } from './types.ts'

export class LicenseError extends Exception {
  static status = 402
  static code = 'E_LICENSE_ERROR'
}

export class LicenseMissingError extends LicenseError {
  static status = 402
  static code = 'E_LICENSE_MISSING'

  constructor(message = 'Geçerli bir Atlas lisans anahtarı bulunamadı.') {
    super(message, { status: 402, code: 'E_LICENSE_MISSING' })
  }
}

export class LicenseExpiredError extends LicenseError {
  static status = 402
  static code = 'E_LICENSE_EXPIRED'

  constructor(expiresAt: string) {
    super(
      `Atlas lisans süreniz ${expiresAt} tarihinde sona ermiştir. Lütfen lisansınızı yenileyiniz.`,
      {
        status: 402,
        code: 'E_LICENSE_EXPIRED',
      }
    )
  }
}

export class LicenseInvalidSignatureError extends LicenseError {
  static status = 403
  static code = 'E_LICENSE_TAMPERED'

  constructor(message = 'Atlas lisans imzası geçersiz veya lisans dosyası değiştirilmiş.') {
    super(message, { status: 403, code: 'E_LICENSE_TAMPERED' })
  }
}

export class LicenseModuleRestrictedError extends LicenseError {
  static status = 403
  static code = 'E_PLAN_UPGRADE_REQUIRED'

  readonly addonSlug: string
  readonly requiredPlan: LicensePlan

  constructor(addonSlug: string, requiredPlan: LicensePlan) {
    super(
      `'${addonSlug}' eklentisi mevcut lisans planınız kapsamında değildir. Bu özelliği kullanmak için en az '${requiredPlan.toUpperCase()}' paketine yükseltmelisiniz.`,
      {
        status: 403,
        code: 'E_PLAN_UPGRADE_REQUIRED',
      }
    )
    this.addonSlug = addonSlug
    this.requiredPlan = requiredPlan
  }
}

export class LicenseUserLimitExceededError extends LicenseError {
  static status = 403
  static code = 'E_LICENSE_USER_LIMIT_EXCEEDED'

  constructor(currentUserCount: number, maxUsers: number) {
    super(
      `Lisansınız maksimum ${maxUsers} kullanıcıya izin vermektedir. Mevcut aktif kullanıcı sayısı: ${currentUserCount}. Yeni kullanıcı eklemek için lisans kotanızı artırınız.`,
      {
        status: 403,
        code: 'E_LICENSE_USER_LIMIT_EXCEEDED',
      }
    )
  }
}
