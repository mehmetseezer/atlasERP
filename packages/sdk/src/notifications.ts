/**
 * Bildirimler (Modül Kitapçığı 2): command transaction'ıyla birlikte yazılır, commit sonrası
 * canlı iletilir. Kullanıcı tercihleri olay türü (`kind`) bazındadır; `mandatory` bildirimler
 * (onay talepleri) kapatılamaz.
 */
export interface NotificationInput {
  /** `<modül>.<olay>` (ör. `sales.order-approval-requested`). */
  readonly kind: string
  readonly title: string
  readonly body?: string
  /** Uygulama içi yol (`/sales/orders/…`). */
  readonly link?: string
  readonly resource?: { readonly type: string; readonly id: string }
  readonly mandatory?: boolean
  /**
   * İşlemi yapan kullanıcı da alıcıysa bildirim ona da gider: sonucu saatler sonra belli olan arka plan
   * işlerinde (ör. belge gönderimi) işi başlatan kişi sonucu görmemiştir.
   */
  readonly includeActor?: boolean
}

export interface NotificationAccess {
  /** Kullanıcılara bildirim gönderir; işlemi yapan kullanıcı listeden çıkarılır. Gönderilen sayısını döner. */
  notify(userIds: readonly string[], notification: NotificationInput): Promise<number>
}

/** Şirket ve modül kapsamlı süreç içi önbellek (PDF: Cache, LRU). */
export interface CacheAccess {
  get<T>(key: string): T | undefined
  set<T>(key: string, value: T, ttlMs: number): void
  getOrSet<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T>
  delete(key: string): void
}
