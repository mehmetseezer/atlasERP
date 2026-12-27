/**
 * Yeni Nesil ÖKC (yazar kasa POS) bağlantısı (Modül Kitapçığı pos, "Sözleşmeler"; ADR-0033). Cihaz markası bir
 * sağlayıcıdır: kendi modülünden `EcrProviders` noktasına eklenir, pos'ta değişiklik gerekmez.
 */
import { __ } from '@atlas/kernel'
import { defineProviderPoint } from '@atlas/sdk'

export interface EcrDevice {
  /** Cihazın mali sicil numarası */
  readonly deviceId: string
  readonly model: string
}

export interface EcrSale {
  /** Satışın değişmeyen kimliği: yanıtı alınamayan satış aynı kimlikle yeniden gönderilir */
  readonly receiptId: string
  /** KDV dahil */
  readonly total: string
  readonly lines: ReadonlyArray<{
    readonly name: string
    readonly qty: string
    readonly uomCode: string
    /** İskonto sonrası, KDV dahil */
    readonly total: string
    /** KDV oranı "1/5" */
    readonly taxRate: string
  }>
  readonly payments: ReadonlyArray<{ readonly method: 'cash' | 'card' | 'gift'; readonly amount: string }>
}

export interface EcrStatus {
  readonly ready: boolean
  readonly message: string
}

/** Cihaz çağrıları transaction dışında yapılır; başarısızsa EcrError fırlatılır. */
export interface EcrProvider {
  /** Kurulumda benzersiz; küçük harf, rakam ve tire. Kasada saklanır, sonradan değiştirilmez. */
  readonly code: string
  readonly name: string
  /** Fişi basar. Aynı `receiptId` ikinci kez gelirse yeni fiş basmamalı, ilk fişin numarasını dönmelidir. */
  sale(device: EcrDevice, sale: EcrSale): Promise<{ readonly receiptNo: string }>
  /** Basılmış fişi iptal fişiyle geri alır; iptal edilmiş fişte hata vermez. */
  void(device: EcrDevice, receipt: { readonly receiptId: string; readonly receiptNo: string }): Promise<void>
  /** Z raporunu alır, numarasını döner. */
  zReport(device: EcrDevice): Promise<{ readonly zReportNo: string }>
  status(device: EcrDevice): Promise<EcrStatus>
}

export const EcrProviders = defineProviderPoint<Record<string, never>, readonly EcrProvider[]>('pos.ecr-providers')

export class EcrError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = __('EcrError')
  }
}
