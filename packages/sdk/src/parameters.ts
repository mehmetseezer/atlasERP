/**
 * Tarihli parametreler (Modül Kitapçığı 0: mevzuattan gelen oran ve sınırlar koda yazılmaz).
 * Modül parametreyi varsayılan değer serisiyle tanımlar; platform veya şirket bazında yeni
 * dönem değeri eklenebilir. Okuma her zaman belge tarihine göre yapılır.
 */
export type ParameterType = 'integer' | 'ratio' | 'money' | 'text' | 'boolean' | 'json'

export interface ParameterDefinitionInput {
  /** `<modül>.<ad>` (ör. `base.vat.reduced-rate`). */
  readonly key: string
  readonly type: ParameterType
  readonly label: string
  /** Varsayılan dönem değerleri: `from` (YYYY-AA-GG) itibarıyla geçerli. */
  readonly defaults?: ReadonlyArray<{ readonly from: string; readonly value: unknown }>
  /** true ise şirket bazında değiştirilebilir; false ise yalnızca platform geneli. Varsayılan true. */
  readonly perCompany?: boolean
}

export interface ParameterRegistry {
  define(definition: ParameterDefinitionInput): void
}

export interface ParameterAccess {
  /** `date` (YYYY-AA-GG) itibarıyla geçerli değer; tanımlı değer yoksa undefined. Varsayılan tarih: bugün. */
  get<T = unknown>(key: string, date?: string): Promise<T | undefined>
  /** get ile aynı; değer yoksa hata verir. */
  require<T = unknown>(key: string, date?: string): Promise<T>
}
