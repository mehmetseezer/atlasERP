/** Ürün ekranının genişleme noktası: modül, panel ekleyen modülleri bilmez (Modül Kitapçığı 01, kural 7). */
import { definePanelSlot } from '@atlas/sdk'

/** Ürün kartında başka modüllerin paneli. */
export const ProductPanel = definePanelSlot<{ readonly productId: string }>('product.product-panel')
