export class InvalidStateTransitionError extends Error {
  constructor(fromState: string, toState: string, reason?: string) {
    super(`Geçersiz sipariş durum geçişi: '${fromState}' -> '${toState}'. ${reason || ''}`.trim())
    this.name = 'InvalidStateTransitionError'
  }
}

export class OptimisticLockException extends Error {
  constructor(
    message: string = 'Kayıt başka bir kullanıcı tarafından güncellendi. Lütfen sayfayı yenileyip tekrar deneyin.'
  ) {
    super(message)
    this.name = 'OptimisticLockException'
  }
}

export class CrossCompanyAccessDenied extends Error {
  constructor(message: string = 'Şirketler arası veri erişim ihlali tespit edildi.') {
    super(message)
    this.name = 'CrossCompanyAccessDenied'
  }
}

export class CreditLimitExceededError extends Error {
  constructor(message: string = 'Müşteri kredi limiti aşıldı.') {
    super(message)
    this.name = 'CreditLimitExceededError'
  }
}
