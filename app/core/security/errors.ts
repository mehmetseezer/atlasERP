/**
 * Atlas ERP — Standard Security & Domain Error Hierarchy
 */

export class SecurityError extends Error {
  public status: number

  constructor(message: string, status: number = 403) {
    super(message)
    this.name = 'SecurityError'
    this.status = status
  }
}

export class AuthenticationError extends SecurityError {
  constructor(message: string = 'Kullanıcı kimliği doğrulanamadı.') {
    super(message, 401)
    this.name = 'AuthenticationError'
  }
}

export class UserInactiveError extends SecurityError {
  constructor(message: string = 'Kullanıcı hesabı aktif değil veya askıya alınmış.') {
    super(message, 403)
    this.name = 'UserInactiveError'
  }
}

export class AuthorizationDeniedError extends SecurityError {
  constructor(message: string = 'Bu işlemi gerçekleştirmek için yetkiniz bulunmuyor.') {
    super(message, 403)
    this.name = 'AuthorizationDeniedError'
  }
}

export class PermissionDeniedError extends SecurityError {
  public permission: string
  public userId?: number
  public companyId?: number | null

  constructor(permission: string, userId?: number, companyId?: number | null) {
    super(
      `Erişim Reddedildi: '${permission}' iznine sahip değilsiniz (Kullanıcı: ${userId ?? 'anonim'}, Şirket: ${companyId ?? 'genel'}).`,
      403
    )
    this.name = 'PermissionDeniedError'
    this.permission = permission
    this.userId = userId
    this.companyId = companyId
  }
}

export class RecordAccessDeniedError extends SecurityError {
  public resourceType: string
  public resourceId: string | number
  public action: string

  constructor(resourceType: string, resourceId: string | number, action: string = 'read') {
    super(
      `Kayıt Erişim Reddedildi: '${resourceType}' (#${resourceId}) kaydı üzerinde '${action}' yetkiniz bulunmuyor.`,
      403
    )
    this.name = 'RecordAccessDeniedError'
    this.resourceType = resourceType
    this.resourceId = resourceId
    this.action = action
  }
}

export class CompanyAccessDeniedError extends SecurityError {
  public requestedCompanyId: number
  public userId?: number

  constructor(requestedCompanyId: number, userId?: number) {
    super(
      `Şirket Erişim Reddedildi: #${requestedCompanyId} numaralı şirkete erişim yetkiniz bulunmuyor (Kullanıcı: #${userId}).`,
      403
    )
    this.name = 'CompanyAccessDeniedError'
    this.requestedCompanyId = requestedCompanyId
    this.userId = userId
  }
}
