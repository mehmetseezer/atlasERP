/** Satın alma ekranının genişleme noktası: modül, panel ekleyen modülleri bilmez (Modül Kitapçığı 01, kural 7). */
import { definePanelSlot } from '@atlas/sdk'

/** Satın alma siparişi ekranında başka modüllerin paneli. */
export const PurchaseOrderPanel = definePanelSlot<{ readonly orderId: string; readonly supplierId: string; readonly status: string }>('purchase.order-panel')
