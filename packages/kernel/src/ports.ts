/** Saat portu. Domain ve application katmanı zamanı yalnızca bu port üzerinden okur. */
export interface Clock {
  now(): Date
}

/** Kimlik üretici portu. */
export interface IdGenerator {
  next(): string
}

/** İşlemi başlatan kimlik (PDF 3.4 Execution Context: principal). */
export interface Principal {
  readonly id: string
  readonly kind: 'user' | 'system' | 'api-token'
  readonly permissions?: readonly string[]
}
