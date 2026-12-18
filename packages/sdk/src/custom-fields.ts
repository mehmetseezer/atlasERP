/**
 * Özel alanlar (ADR-0010). Kurum, modülün izin verdiği kayıt türlerine kendi alanlarını ekler;
 * migration gerekmez. Modül kayıt türünü `register` içinde hedef olarak bildirir, değerleri
 * handler içinde `ctx.customFields` ile okur ve yazar. Alan tanımları base'in yönetim ekranından
 * yapılır.
 */

export type CustomFieldType =
  'text' | 'longtext' | 'integer' | 'decimal' | 'date' | 'boolean' | 'select' | 'multiselect' | 'link'

export const CUSTOM_FIELD_TYPES: readonly CustomFieldType[] = [
  'text',
  'longtext',
  'integer',
  'decimal',
  'date',
  'boolean',
  'select',
  'multiselect',
  'link',
]

export interface CustomFieldOption {
  readonly value: string
  readonly label: string
}

export interface CustomFieldDefinition {
  readonly id: string
  /** Hedef kayıt türü (ör. `contacts.partner`). */
  readonly resourceType: string
  /** Kayıt türünde tekil kod (ör. `sektor`); değer nesnesinin anahtarıdır, sonradan değişmez. */
  readonly code: string
  readonly label: string
  readonly type: CustomFieldType
  readonly required: boolean
  /** Listelerde ve sorgularda filtrelenebilir (indeksli arama). */
  readonly filterable: boolean
  /** select ve multiselect seçenekleri. */
  readonly options: readonly CustomFieldOption[]
  /** integer: tam sayı sınırı; decimal: küçük birim cinsinden sınır. */
  readonly min: number | null
  readonly max: number | null
  /** text ve longtext için en çok karakter. */
  readonly maxLength: number | null
  /** decimal için ondalık basamak (0-6). */
  readonly scale: number | null
  /** link için hedef kayıt türü (ör. `contacts.partner`). */
  readonly linkType: string | null
  readonly help: string | null
  readonly sequence: number
  readonly active: boolean
  readonly version: number
}

/**
 * Okunan değer: text/longtext/date/select/link → string, integer → number, decimal → string
 * ("1250.50"; float yok), boolean → boolean, multiselect → string[].
 */
export type CustomFieldValue = string | number | boolean | readonly string[]

export type CustomFieldValues = Readonly<Record<string, CustomFieldValue>>

export interface CustomFieldTarget {
  /** `<modül>.<kayıt>` (ör. `contacts.partner`). */
  readonly type: string
  readonly label: string
}

export interface CustomFieldRegistry {
  /** Kayıt türünü özel alan hedefi olarak bildirir. Tür modül önekiyle başlamalı. */
  target(target: CustomFieldTarget): void
}

export interface CustomFieldAccess {
  /** Şirketin etkin alan tanımları, sıraya göre. */
  definitions(resourceType: string): Promise<CustomFieldDefinition[]>
  /** Kaydın değerleri (alan kodu → değer). Değeri olmayan alan nesnede yer almaz. */
  values(resourceType: string, resourceId: string): Promise<CustomFieldValues>
  /**
   * Değerleri doğrulayıp yazar. Boş değer ("" / null / []) alanı temizler. Verilmeyen alanlar
   * değişmez; ancak `complete: true` ise (kayıt formu) zorunlu alanların hepsi denetlenir.
   * Hatalar `custom.<kod>` yoluyla tek bir ValidationError'da toplanır. Yazma transaction'ı gerekir.
   */
  set(
    resourceType: string,
    resourceId: string,
    input: Readonly<Record<string, unknown>>,
    options?: { readonly complete?: boolean }
  ): Promise<CustomFieldValues>
  /** Kaydın bütün değerlerini siler (kayıt silinirken). */
  remove(resourceType: string, resourceId: string): Promise<void>
  /** Filtrelenebilir alanda değere eşit kayıtların kimlikleri. */
  search(resourceType: string, code: string, value: unknown): Promise<string[]>
}

/** Yönetim ekranının alan tanımı girdisi (base). */
export interface CustomFieldDefinitionInput {
  readonly id?: string
  readonly version?: number
  readonly resourceType: string
  readonly code: string
  readonly label: string
  readonly type: CustomFieldType
  readonly required?: boolean
  readonly filterable?: boolean
  readonly options?: readonly CustomFieldOption[]
  readonly min?: number | null
  readonly max?: number | null
  readonly maxLength?: number | null
  readonly scale?: number | null
  readonly linkType?: string | null
  readonly help?: string | null
  readonly sequence?: number
  readonly active?: boolean
}
