/**
 * Accounting & General Ledger Domain Errors
 */

export class AccountingError extends Error {
  public readonly status: number
  public readonly code: string

  constructor(message: string, code: string = 'E_ACCOUNTING_ERROR', status: number = 422) {
    super(message)
    this.name = 'AccountingError'
    this.code = code
    this.status = status
  }
}

export class PostedJournalImmutableError extends AccountingError {
  constructor(entryRef?: string) {
    const label = entryRef ? ` (${entryRef})` : ''
    super(
      `Onaylanmış (posted) yevmiye kaydı${label} değiştirilemez veya silinemez. Düzeltme için ters kayıt (reversal) oluşturun.`,
      'E_POSTED_JOURNAL_IMMUTABLE',
      409
    )
    this.name = 'PostedJournalImmutableError'
  }
}

export class AccountingPeriodLockedError extends AccountingError {
  constructor(entryDate: string, lockDate: string) {
    super(
      `Mali dönem kilitli: ${entryDate} tarihi, dönem kilit tarihi (${lockDate}) veya öncesindedir.`,
      'E_ACCOUNTING_PERIOD_LOCKED',
      409
    )
    this.name = 'AccountingPeriodLockedError'
  }
}

export class UnbalancedJournalEntryError extends AccountingError {
  constructor(totalDebit: number, totalCredit: number) {
    super(
      `Yevmiye fişi dengede değil: Borç (${totalDebit.toFixed(2)}) != Alacak (${totalCredit.toFixed(2)}).`,
      'E_UNBALANCED_JOURNAL_ENTRY',
      422
    )
    this.name = 'UnbalancedJournalEntryError'
  }
}

export class IntegratorNotConfiguredError extends AccountingError {
  constructor(providerName: string, reason?: string) {
    const detail = reason ? ` (${reason})` : ''
    super(
      `E-Dönüşüm entegratörü '${providerName}' üretim için yapılandırılmamış${detail}.`,
      'E_INTEGRATOR_NOT_CONFIGURED',
      503
    )
    this.name = 'IntegratorNotConfiguredError'
  }
}
