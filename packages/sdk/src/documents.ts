/**
 * Belge çıktısı: modül belgesini bu modelle anlatır, PDF'i platform üretir (ADR-0041). Bütün metinler biçimlenmiş gelir
 * (tarih "26.12.2026", tutar "1.250,00"); platform hesap ve çeviri yapmaz.
 */
export interface PrintParty {
  /** "Müşteri", "Alıcı", "Satıcı" */
  readonly title: string
  readonly name: string
  /** Adres, vergi dairesi ve no gibi satırlar; boş satır atlanır */
  readonly lines: readonly string[]
}

export interface PrintColumn {
  readonly label: string
  readonly align?: 'left' | 'right'
  /** Verilmezse sütun içeriği kadardır; en az bir sütun `fill` olmalıdır (kalan genişliği alır) */
  readonly fill?: boolean
}

export interface PrintDocument {
  /** "Satış teklifi" */
  readonly title: string
  readonly number: string
  /** Antet: belgeyi düzenleyen şirket */
  readonly issuer: { readonly name: string; readonly lines: readonly string[]; readonly logo?: { readonly mime: 'image/png' | 'image/jpeg'; readonly data: Uint8Array } }
  readonly parties?: readonly PrintParty[]
  /** Tarih, geçerlilik, ETTN gibi belge bilgileri */
  readonly facts?: ReadonlyArray<{ readonly label: string; readonly value: string }>
  readonly table: {
    readonly columns: readonly PrintColumn[]
    /** `section` ve `note` satırında tek hücre vardır, bütün genişliğe yayılır */
    readonly rows: ReadonlyArray<{ readonly kind?: 'line' | 'section' | 'note'; readonly cells: readonly string[] }>
  }
  readonly totals?: ReadonlyArray<{ readonly label: string; readonly value: string; readonly strong?: boolean }>
  readonly notes?: ReadonlyArray<{ readonly title: string; readonly text: string }>
  /** Karekod içeriği */
  readonly qr?: string
  /** Her sayfanın altındaki açıklama; sayfa numarası ayrıca yazılır */
  readonly footer?: string
}

export interface DocumentAccess {
  /** A4 PDF üretir. */
  pdf(document: PrintDocument): Promise<Uint8Array>
}

export interface CorrespondenceDraft {
  readonly recipient: string
  readonly subject: string
  /** Düz metin */
  readonly body: string
  readonly attachments?: ReadonlyArray<{ readonly name: string; readonly data: Uint8Array }>
}

/** Kayda bağlı yazışma (ADR-0024): ileti kaydın "Yazışma" sekmesine düşer ve kuyruktan gönderilir. */
export interface CorrespondenceAccess {
  /** Kurulumda e-posta gönderimi açık mı (ATLAS_MAIL_TRANSPORT) */
  readonly canSend: boolean
  /**
   * Yalnızca modülün kendi kayıt türleri için ve yalnızca command'da. İleti command transaction'ıyla birlikte yazılır;
   * kaydı görme ve yazma yetkisini çağıran handler denetler. İletinin kimliğini döner.
   */
  send(resourceType: string, resourceId: string, draft: CorrespondenceDraft): Promise<string>
}
