import { ConflictError, InfrastructureError, type AtlasError, __ } from '@atlas/kernel'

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

/** Parametreli SQL parçası; kolon adını çağıran doğrular. */
export interface SqlFragment {
  readonly sql: string
  readonly bindings: string[]
}

export interface Dialect {
  readonly capabilities: DialectCapabilities
  /** Yazma transaction'ını başlatan ifade. */
  readonly beginWrite: string
  readonly beginRead: string
  /** Sürücü hatasını Atlas hata sınıfına çevirir. */
  mapError(error: unknown): AtlasError
  /** Kolon metinle başlıyor mu; Türkçe büyük/küçük harf ayrılmaz (I-ı, İ-i). */
  startsWith(column: string, text: string): SqlFragment
  /** Kolon listedeki değerlerden biri mi; liste tek parametredir, uzunluğu sınırlı değildir. */
  inList(column: string, values: ReadonlyArray<string | number>): SqlFragment
  /** Türkçe alfabeye göre sıralama ifadesi */
  textOrder(column: string): string
}

/** GLOB deseni: her harf iki yazımıyla, joker karakterler düz metin olarak eşleşir. */
function globPrefix(text: string): string {
  const letters = [...text].map((char) => {
    const lower = char.toLocaleLowerCase('tr')
    const upper = char.toLocaleUpperCase('tr')
    if (lower !== upper && [...lower].length === 1 && [...upper].length === 1) return `[${lower}${upper}]`
    return '*?['.includes(char) ? `[${char}]` : char
  })
  return `${letters.join('')}*`
}

/** ASCII dışı Türkçe harfler, alfabede kendinden önceki harfin hemen arkasına düşer ('{', 'z' harfinden sonradır). */
const TURKISH_ORDER: ReadonlyArray<readonly [string, string]> = [
  ['ç', 'c{'], ['Ç', 'c{'], ['ğ', 'g{'], ['Ğ', 'g{'], ['ı', 'h{'], ['I', 'h{'], ['İ', 'i'],
  ['ö', 'o{'], ['Ö', 'o{'], ['ş', 's{'], ['Ş', 's{'], ['ü', 'u{'], ['Ü', 'u{'],
]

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
  startsWith: (column, text) => ({ sql: `${column} GLOB ?`, bindings: [globPrefix(text)] }),
  inList: (column, values) => ({ sql: `${column} IN (SELECT value FROM json_each(?))`, bindings: [JSON.stringify(values)] }),
  textOrder: (column) => `lower(${TURKISH_ORDER.reduce((sql, [from, to]) => `replace(${sql}, '${from}', '${to}')`, column)})`,
  mapError(error: unknown): AtlasError {
    if (error instanceof ConflictError || error instanceof InfrastructureError) return error
    const code = typeof error === 'object' && error !== null ? String((error as { code?: unknown }).code ?? '') : ''
    const message = error instanceof Error ? error.message : String(error)
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
      return new ConflictError(__('Benzersizlik kısıtı ihlal edildi.'), { cause: error, details: { driverCode: code } })
    }
    if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      return new ConflictError(__('Referans bütünlüğü ihlal edildi.'), { cause: error, details: { driverCode: code } })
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
