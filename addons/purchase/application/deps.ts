/** Uygulama katmanının bağımlılıkları ve erişim tanımları. */
import { translated } from '@atlas/kernel'
import { localDate } from '@atlas/sdk'
import type { Approvals, Bills, Modules, Partners, Products, References, Warehouses } from './ports/catalog.ts'
import type { PurchaseTables } from './tables.ts'

export interface PurchaseDeps {
  readonly t: PurchaseTables
  readonly partners: Partners
  readonly products: Products
  readonly refs: References
  readonly approvals: Approvals
  readonly modules: Modules
  /** Yalnızca `modules.has('stock')` iken çağrılır */
  readonly warehouses: Warehouses
  /** Yalnızca `modules.has('finance')` iken çağrılır */
  readonly bills: Bills
}

const p = (permission: string) => ({ permission }) as const

export const O_READ = p('purchase.order.read')
export const O_CREATE = p('purchase.order.create')
export const O_UPDATE = p('purchase.order.update')
export const O_DELETE = p('purchase.order.delete')
export const O_CONFIRM = p('purchase.order.confirm')
export const O_CANCEL = p('purchase.order.cancel')
export const O_CLOSE = p('purchase.order.close')
export const O_EXPORT = p('purchase.order.export')
/** Yalnızca sistem (onay, stock ve finance olay tüketicileri). */
export const O_RECORD = p('purchase.order.record')
export const SP_READ = p('purchase.supplier-price.read')
export const SP_MANAGE = p('purchase.supplier-price.manage')
export const SETTINGS = p('purchase.settings.manage')
/** Kayıt kuralı "kendi siparişleri": bu izin yoksa yalnızca alıcısı olduğu ve alıcısız siparişler görünür. */
export const READ_ALL = 'purchase.order.read-all'

export const ORDER_SEQUENCE = translated({
  code: 'purchase.order',
  pattern: 'SA-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Satın alma siparişi',
} as const)

export const ORDER_RESOURCE = 'purchase.order'
export const SUPPLIER_PRICE_RESOURCE = 'purchase.supplier-price'
/** Onay motorunda belge türü. */
export const APPROVAL_ORDER = 'purchase.order'

/** Yerel para birimi: kur base'de "1 birimin TL karşılığı" olarak tutulur. */
export const LOCAL_CURRENCY = 'TRY'

export const DATE = /^\d{4}-\d{2}-\d{2}$/
export const today = (ctx: { now(): Date }) => localDate(ctx.now())
