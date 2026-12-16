/**
 * Veri koruma (PDF 8.9). Modül yalnızca kendi sırlarını okur (`<modül>.<ad>`); alan şifrelemesinde
 * bağlam olarak modül adı ve verilen alan anahtarı kullanılır (ör. `contacts.partner.tax_id:<kayıt-id>`).
 */
export interface SecretAccess {
  /** Aktif şirketin sırrı, yoksa platform geneli sır; ikisi de yoksa undefined. */
  get(name: string): Promise<string | undefined>
}

export interface FieldCrypto {
  /** Değeri şifreler. `field` değerin bağlamıdır (tablo.kolon:kayıt-id önerilir); çözerken aynısı verilmelidir. */
  encrypt(value: string, field: string): string
  decrypt(value: string, field: string): string
  /** Şifreli alanda eşitlik araması için kör indeks. */
  blindIndex(value: string, field: string): string
}
