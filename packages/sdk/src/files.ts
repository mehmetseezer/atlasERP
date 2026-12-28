/** Modülün dosya deposuna yazdığı dosya. */
export interface FileInfo {
  readonly id: string
  readonly name: string
  readonly mime: string
  readonly size: number
}

/**
 * Handler'ın dosya deposuna erişimi: kaydın alanı olan dosyalar için (ör. ürün görseli). Modül yalnızca
 * kendi yazdığı dosyayı okur ve gizler; kaydı görme yetkisini çağıran handler denetler.
 */
export interface FileAccess {
  /** Dosyayı yazar; uzantı, imza ve boyut platformda denetlenir. Command transaction'ına katılır. */
  store(input: { readonly name: string; readonly data: Uint8Array }): Promise<FileInfo>
  read(id: string): Promise<{ readonly file: FileInfo; readonly data: Uint8Array }>
  /** Resmin küçük hâli (en çok 320 piksel); resim olmayan dosyada "bulunamadı" verir. */
  thumbnail(id: string): Promise<{ readonly mime: string; readonly data: Uint8Array }>
  /** Dosya silinmez, gizlenir; sonraki okuma "bulunamadı" verir. */
  hide(id: string): Promise<void>
}
