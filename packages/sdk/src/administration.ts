/**
 * Yönetim portu (Modül Kitapçığı, base · Kurulum ekranları). Numara serisi şablonları, kurulu
 * modüller ve denetim kaydı Core'dadır; bu port onları yalnızca manifest'inde 'administration'
 * kabiliyetini bildiren ve güveni 'core' olan modüle (base) açar.
 */
import type { SequenceReset } from './sequences.ts'
import type { CustomFieldDefinition, CustomFieldDefinitionInput, CustomFieldTarget } from './custom-fields.ts'

export interface AdminSequence {
  readonly code: string
  /** Seriyi tanımlayan modül. */
  readonly owner: string
  readonly label?: string
  readonly defaultPattern: string
  readonly defaultReset: SequenceReset
  /** Bugün geçerli şablon (şirkete özel değişiklik varsa o). */
  readonly pattern: string
  readonly reset: SequenceReset
  readonly overridden: boolean
  /** Seri bu dönemde kullanıldıysa değişiklik bir sonraki dönemden geçerli olur. */
  readonly pending?: { readonly pattern: string; readonly reset: SequenceReset; readonly from: string }
  /** Bu dönemde verilen son numaranın sayacı (0: henüz kullanılmadı). */
  readonly lastValue: number
  /** Sıradaki numaranın önizlemesi; kesin numara değildir. */
  readonly preview: string
}

export interface AdminSequenceChange {
  /** null: hemen geçerli; aksi halde YYYY-AA-GG itibarıyla. */
  readonly appliesFrom: string | null
}

export interface AdminModule {
  readonly id: string
  readonly name: string
  readonly version: string | undefined
  readonly trust: string | undefined
  /** Çalışma durumu (READY, FAILED …). */
  readonly state: string
  /** Kurulum durumu (ENABLED, DISABLED …). */
  readonly installState: string
  readonly installedAt: string | null
  readonly failure?: string
  readonly dependencies: readonly string[]
  /** Kayıtlı kurulum durumu; `installState`ten farklıysa değişiklik yeniden başlatmayı bekler. */
  readonly nextState: string
  /** Zorunlu modül kapatılamaz. */
  readonly locked: boolean
  /** Açılınca birlikte açılacak (kurulu değilse kurulacak) modüller. */
  readonly opensWith: readonly string[]
  /** Kapatılınca birlikte kapanacak modüller. */
  readonly closesWith: readonly string[]
}

export interface AdminAuditFilter {
  readonly companyId?: string
  readonly actorId?: string
  /** Eylem adının başı (ör. `base.` ya da `base.update-user`). */
  readonly action?: string
  readonly resourceType?: string
  readonly resourceId?: string
  readonly outcome?: 'success' | 'denied' | 'failed'
  /** YYYY-AA-GG (dahil). */
  readonly from?: string
  /** YYYY-AA-GG (dahil). */
  readonly to?: string
  readonly limit?: number
  readonly offset?: number
}

export interface AdminAuditEntry {
  readonly seq: number
  readonly id: string
  readonly occurredAt: string
  readonly companyId: string | null
  readonly actorId: string | null
  readonly authMethod: string | null
  readonly action: string
  readonly resourceType: string | null
  readonly resourceId: string | null
  readonly outcome: 'success' | 'denied' | 'failed'
  readonly reason: string | null
  readonly ip: string | null
  readonly correlationId: string | null
  readonly changes: unknown
}

export interface AdministrationAccess {
  readonly sequences: {
    /** Kurulumdaki bütün seriler, şirkete göre etkin şablon ve sayaçla. */
    list(companyId: string): Promise<AdminSequence[]>
    /**
     * Şirkete özel şablon. Seri bu dönemde kullanıldıysa değişiklik bir sonraki dönemden geçerli
     * olur; hiç sıfırlanmayan ve kullanılmış bir seri değiştirilemez. Yazma transaction'ı gerektirir.
     */
    setTemplate(companyId: string, code: string, pattern: string, reset: SequenceReset): Promise<AdminSequenceChange>
  }
  readonly modules: {
    list(): Promise<AdminModule[]>
    /**
     * Modülü bağımlılıklarıyla açar (kurulu değilse kurar) ya da ona bağlı modüllerle kapatır; değişen modülleri
     * döner. Veri silinmez, etkisi yeniden başlatmadadır (ADR-0005). Yazma transaction'ı gerektirir.
     */
    setEnabled(id: string, enabled: boolean): Promise<string[]>
    /** Bu sürecin açılış anı; yeniden başlatmanın bittiği buradan anlaşılır. */
    readonly startedAt: string
    /** Süreç kendini yeniden başlatabiliyorsa verilir (gözetmen altında çalışırken). */
    readonly restart?: () => void
  }
  readonly audit: {
    search(filter: AdminAuditFilter): Promise<{ entries: AdminAuditEntry[]; hasMore: boolean }>
  }
  readonly customFields: {
    /** Modüllerin bildirdiği hedef kayıt türleri. */
    targets(): CustomFieldTarget[]
    /** Şirketin alan tanımları (pasifler dahil). */
    list(companyId: string, resourceType?: string): Promise<CustomFieldDefinition[]>
    get(companyId: string, id: string): Promise<CustomFieldDefinition>
    /** Yeni tanım veya sürüm denetimli güncelleme. Kod ve tür değer varken değişmez. Yazma transaction'ı gerektirir. */
    save(companyId: string, input: CustomFieldDefinitionInput): Promise<CustomFieldDefinition>
    /** Alanda kayıtlı değer sayısı. */
    usage(companyId: string, id: string): Promise<number>
  }
}

export interface AdministrationRegistry {
  /** Yönetim portu. Yalnızca 'administration' kabiliyeti ve 'core' güveniyle. */
  access(): AdministrationAccess
}
