import { ConflictError, InfrastructureError, type AtlasError } from '@atlas/kernel'

/** PDF 7.4: modül kodu veritabanı adını bilmez, yalnızca capability sorar. */
export interface DialectCapabilities {
  readonly name: 'sqlite' | 'postgres'
  readonly supportsRls: boolean
  readonly supportsSkipLocked: boolean
  readonly supportsListenNotify: boolean
  readonly supportsRowLock: boolean
  readonly supportsSchemas: boolean
  readonly multiWriter: boolean
}

export interface Dialect {
  readonly capabilities: DialectCapabilities
  /** Yazma transaction'ını başlatan ifade. */
  readonly beginWrite: string
  readonly beginRead: string
  /** Sürücü hatasını Atlas hata sınıfına çevirir. */
  mapError(error: unknown): AtlasError
}

export const sqliteDialect: Dialect = {
  capabilities: Object.freeze({
    name: 'sqlite',
    supportsRls: false,
    supportsSkipLocked: false,
    supportsListenNotify: false,
    supportsRowLock: false,
    supportsSchemas: false,
    multiWriter: false,
  }),
  beginWrite: 'BEGIN IMMEDIATE',
  beginRead: 'BEGIN DEFERRED',
  mapError(error: unknown): AtlasError {
    if (error instanceof ConflictError || error instanceof InfrastructureError) return error
    const code = typeof error === 'object' && error !== null ? String((error as { code?: unknown }).code ?? '') : ''
    const message = error instanceof Error ? error.message : String(error)
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
      return new ConflictError('Benzersizlik kısıtı ihlal edildi.', { cause: error, details: { driverCode: code } })
    }
    if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      return new ConflictError('Referans bütünlüğü ihlal edildi.', { cause: error, details: { driverCode: code } })
    }
    if (code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED') {
      return new InfrastructureError('Veritabanı meşgul; yazma kilidi alınamadı.', {
        cause: error,
        details: { driverCode: code, retryable: true },
      })
    }
    return new InfrastructureError(`Veritabanı hatası: ${message}`, { cause: error, details: { driverCode: code } })
  },
}
