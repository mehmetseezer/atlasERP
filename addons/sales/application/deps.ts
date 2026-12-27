/** Uygulama katmanının bağımlılıkları ve erişim tanımları. */
import { translated } from '@atlas/kernel'
import type { Approvals, Costs, Finance, Modules, Partners, Products, References, StockOrders } from './ports/catalog.ts'
import type { SalesTables } from './rows.ts'

export interface SalesDeps {
  readonly t: SalesTables
  readonly partners: Partners
  readonly products: Products
  readonly costs: Costs
  readonly refs: References
  readonly approvals: Approvals
  readonly finance: Finance
  readonly modules: Modules
  /** Yalnızca `modules.has('stock')` iken çağrılır */
  readonly stock: StockOrders
}

const p = (permission: string) => ({ permission }) as const

export const Q_READ = p('sales.quotation.read')
export const Q_CREATE = p('sales.quotation.create')
export const Q_UPDATE = p('sales.quotation.update')
export const Q_DELETE = p('sales.quotation.delete')
export const Q_SEND = p('sales.quotation.send')
export const Q_CONFIRM = p('sales.quotation.confirm')
export const O_READ = p('sales.order.read')
export const O_EXPORT = p('sales.order.export')
export const O_CREATE = p('sales.order.create')
export const O_UPDATE = p('sales.order.update')
export const O_DELETE = p('sales.order.delete')
export const O_CONFIRM = p('sales.order.confirm')
export const O_CANCEL = p('sales.order.cancel')
export const O_CLOSE = p('sales.order.close')
export const O_RELEASE = p('sales.order.release-hold')
/** Yalnızca sistem (stock ve finance olay tüketicileri); rol ekranında görünmez. */
export const O_FULFIL = p('sales.order.record-fulfilment')
export const TERMS = p('sales.discount-agreement.manage')
export const SETTINGS = p('sales.settings.manage')
/** Maliyet ve kâr marjı yalnızca ürün maliyetini görebilenlere gösterilir. */
export const COST_READ = 'product.cost.read'
/** Kayıt kuralı "kendi kayıtları": bu izin yoksa yalnızca kendi ve temsilcisiz belgeler görünür. */
export const READ_ALL = 'sales.order.read-all'
/** Liste fiyatının altına birim fiyatla inmek (iş kuralı 1: normalde iskonto kullanılır). */
export const OVERRIDE_PRICE = 'sales.order.override-price'

export const QUOTATION_SEQUENCE = translated({
  code: 'sales.quotation',
  pattern: 'TK-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Satış teklifi',
} as const)
export const ORDER_SEQUENCE = translated({
  code: 'sales.order',
  pattern: 'SS-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Satış siparişi',
} as const)

export const QUOTATION_RESOURCE = 'sales.quotation'
export const ORDER_RESOURCE = 'sales.order'

/** Yerel para birimi: kur base'de "1 birimin TL karşılığı" olarak tutulur. */
export const LOCAL_CURRENCY = 'TRY'
