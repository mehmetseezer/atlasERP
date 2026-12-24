/** Satış ekranının genişleme noktası: modül, panel ekleyen modülleri bilmez (Modül Kitapçığı 01, kural 7). */
import { definePanelSlot } from '@atlas/sdk'

/** Satış siparişi ekranında başka modüllerin paneli. */
export const SalesOrderPanel = definePanelSlot<{ readonly orderId: string; readonly customerId: string; readonly status: string }>('sales.order-panel')
