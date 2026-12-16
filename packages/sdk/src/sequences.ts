/**
 * Belge numaralandırma sözleşmesi (Mimari Kitapçık 3.x "Numbering": core_sequences,
 * transaction içinde artırma). Numara command transaction'ı içinde alınır; transaction
 * geri alınırsa sayaç da geri alınır, böylece seri boşluksuz kalır.
 */

/** Sayacın sıfırlanma dönemi. */
export type SequenceReset = 'never' | 'yearly' | 'monthly'

export interface SequenceDefinitionInput {
  /** `<modül>.<belge>` biçiminde, modül önekiyle başlar (ör. `sales.order`). */
  readonly code: string
  /**
   * Biçim şablonu. Belirteçler: `{YYYY}`, `{YY}`, `{MM}`, `{SEQ}` veya `{SEQ:n}` (n haneye sıfırla doldurur).
   * Örnek: `SO-{YYYY}-{SEQ:5}` → `SO-2026-00042`. Şirket bazında `base` ekranından değiştirilebilir.
   */
  readonly pattern: string
  /** Varsayılan: 'yearly'. */
  readonly reset?: SequenceReset
  readonly label?: string
}

export interface SequenceRegistry {
  /** Modülün kullanacağı numara serisini varsayılan biçimiyle tanımlar (register aşamasında). */
  define(definition: SequenceDefinitionInput): void
}

export interface SequenceOptions {
  /** Belge tarihi; dönem ve şablondaki yıl/ay bundan alınır. Varsayılan: bağlamın şimdiki zamanı. */
  readonly date?: Date | string
}

export interface SequenceAccess {
  /** Kesin numarayı alır ve sayacı artırır. Yalnızca command içinde çağrılabilir. */
  next(code: string, options?: SequenceOptions): Promise<string>
  /** Sıradaki numaranın önizlemesi; sayacı artırmaz ve kesin numara değildir. */
  preview(code: string, options?: SequenceOptions): Promise<string>
}
