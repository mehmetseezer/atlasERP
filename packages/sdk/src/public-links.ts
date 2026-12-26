/**
 * Dışarıya açık bağlantı (ADR-0042): oturumu olmayan ziyaretçi, tahmin edilemeyen bir adresle tek bir kaydın sayfasını
 * açar. Adresteki anahtar şirketi ve kaydı belirler; `publicLink` route'u bu kayıtla ve modülün sistem kimliğiyle çalışır.
 */
export interface PublicLinkAccess {
  /** Kayda yeni anahtar verir; öncekini geçersiz kılar. Yalnızca command'da, modülün kendi kayıt türü için. */
  issue(resourceType: string, resourceId: string): Promise<string>
  /** Kaydın anahtarını kaldırır; adres 404 döner. */
  revoke(resourceType: string, resourceId: string): Promise<void>
}
