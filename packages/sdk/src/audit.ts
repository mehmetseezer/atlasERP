/**
 * Audit sözleşmesi (PDF 8.11). Bus her command için bir audit kaydı yazar; handler
 * `ctx.audit.resource(...)` ile kaydın hangi kaynağa ait olduğunu ve değişiklik farkını ekler.
 * Parola, token, IBAN gibi alanlar Core tarafından redakte edilir.
 */

export type AuditChanges = Readonly<Record<string, { readonly before?: unknown; readonly after?: unknown }>>

export interface AuditAnnotator {
  /** Command'ın audit kaydına kaynak ve (izinli alanlar için) önce/sonra farkını ekler. Son çağrı geçerlidir. */
  resource(type: string, id: string, changes?: AuditChanges): void
}

/** İki kayıt arasında değişen alanların önce/sonra farkı. `fields` verilirse yalnızca o alanlar karşılaştırılır. */
export function auditDiff(
  before: Readonly<Record<string, unknown>> | undefined,
  after: Readonly<Record<string, unknown>> | undefined,
  fields?: readonly string[]
): AuditChanges {
  const keys = fields ?? [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
  const out: Record<string, { before?: unknown; after?: unknown }> = {}
  for (const key of keys) {
    const b = before?.[key]
    const a = after?.[key]
    if (JSON.stringify(b) !== JSON.stringify(a)) out[key] = { before: b ?? null, after: a ?? null }
  }
  return out
}

/** Kaydın geçmişindeki satır: yorum, sistem notu, ek ya da bir komutun yaptığı değişiklik. */
export interface HistoryEntry {
  readonly id: string
  readonly kind: 'comment' | 'note' | 'attachment' | 'change'
  /** Yorum, not ya da dosya adı */
  readonly body: string | null
  /** `change`: komutun adı (ör. `crm.update-lead.v1`) */
  readonly action: string | null
  /** `change`: audit'e yazılan alan farkı */
  readonly changes: AuditChanges | null
  /** İşlemi yapanın adı; sistem işlemlerinde null */
  readonly actorName: string | null
  readonly at: string
}

/** Handler'ın kayıt etkinlik akışına erişimi (yazma yalnızca command'larda). */
export interface ActivityAccess {
  /** Sistem notu ekler (ör. "e-Fatura GİB'e iletildi"). Command transaction'ına katılır. */
  note(resourceType: string, resourceId: string, body: string): Promise<void>
  /** Kullanıcıyı kaydın takipçisi yapar (ör. kaydı oluşturan, onaya atanan). */
  follow(resourceType: string, resourceId: string, userId: string): Promise<void>
  /**
   * Kaydın geçmişi, en yeni önce. Yalnızca modülün kendi kayıt türleri okunur; kaydı görme yetkisini
   * çağıran handler denetler.
   */
  history(resourceType: string, resourceId: string, limit?: number): Promise<HistoryEntry[]>
  /** Oturumdaki kullanıcının açtığı kayıtların kimlikleri (denetim kaydındaki ilk işlem). Yalnızca modülün kendi türleri. */
  openedByMe(resourceType: string): Promise<string[]>
}
