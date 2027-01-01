/** Siparişin tedarikçiyle takibi (ADR-0072): iletildi işareti, teyit ve söz verilen gün, kopyalama, günlük hatırlatma. */
import { defineCommand } from '@atlas/sdk'
import type { PurchaseOrderDetailDto } from './orders.ts'

type Ref = { readonly id: string; readonly version: number }

/** İzin: purchase.order.update. Siparişi telefon, portal ya da elden iletenler için; e-posta bunu kendisi yapar. */
export const MarkPurchaseOrderSent = defineCommand<Ref, PurchaseOrderDetailDto>('purchase.mark-order-sent.v1')

export interface AcknowledgeOrderInput extends Ref {
  /** Söz verilen teslim günü; boşsa beklenen gün geçerli kalır */
  readonly date?: string
  /** Tedarikçinin sipariş onay numarası */
  readonly supplierRef?: string
  readonly note?: string
}
/**
 * İzin: purchase.order.update. Tedarikçinin teyidi ya da ertelemesi; gün değişince depodaki açık mal kabul emri de o güne
 * alınır (stok kuruluysa stock.order.request).
 */
export const AcknowledgePurchaseOrder = defineCommand<AcknowledgeOrderInput, PurchaseOrderDetailDto>('purchase.acknowledge-order.v1')

/** İzin: purchase.order.create. Aynı tedarikçiye bugünün fiyatlarıyla yeni taslak; satın almaya kapanan ürünler atlanır. */
export const CopyPurchaseOrder = defineCommand<{ readonly id: string }, { readonly id: string; readonly skipped: readonly string[] }>(
  'purchase.copy-order.v1'
)
