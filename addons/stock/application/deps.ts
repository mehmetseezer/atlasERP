/** Uygulama katmanının bağımlılıkları ve izinleri (Modül Kitapçığı stock, "İzinler"). */
import { translated } from '@atlas/kernel'
import type { Catalog } from './ports/catalog.ts'
import type { Partners } from './ports/partners.ts'
import type { StockTables } from './rows.ts'

export interface StockDeps {
  readonly t: StockTables
  readonly catalog: Catalog
  readonly partners: Partners
}

/** Stok ekranlarını ve kurulum listelerini okumak */
export const READ = { permission: 'stock.move.read' } as const
export const WAREHOUSE_MANAGE = { permission: 'stock.warehouse.manage' } as const
export const SETTINGS = { permission: 'stock.settings.manage' } as const
/** Üst modüllerin (sales, purchase) sevk/kabul emri ve rezervasyon istemesi */
export const ORDER_REQUEST = { permission: 'stock.order.request' } as const
/** İş emrinin malzeme çıkışı, mamul girişi ve malzeme maliyeti */
export const PRODUCTION_POST = { permission: 'stock.production.post' } as const
/** Kalite kararının karantinaya alma, serbest bırakma ve hurda hareketi */
export const QUARANTINE_POST = { permission: 'stock.quarantine.post' } as const
export const VALUATION_READ = { permission: 'stock.valuation.read' } as const
export const VALUATION_CLOSE = { permission: 'stock.valuation.close' } as const
export const TRANSFER = {
  read: { permission: 'stock.transfer.read' },
  create: { permission: 'stock.transfer.create' },
  update: { permission: 'stock.transfer.update' },
  confirm: { permission: 'stock.transfer.confirm' },
  validate: { permission: 'stock.transfer.validate' },
  cancel: { permission: 'stock.transfer.cancel' },
} as const

export const ADJUSTMENT = {
  read: { permission: 'stock.adjustment.read' },
  create: { permission: 'stock.adjustment.create' },
  approve: { permission: 'stock.adjustment.approve' },
} as const

export const COUNT = {
  read: { permission: 'stock.count.read' },
  create: { permission: 'stock.count.create' },
  validate: { permission: 'stock.count.validate' },
} as const

export const WAREHOUSE_RESOURCE = 'stock.warehouse'
export const LOCATION_RESOURCE = 'stock.location'
export const TRANSFER_RESOURCE = 'stock.transfer'
export const ADJUSTMENT_RESOURCE = 'stock.adjustment'
export const COUNT_RESOURCE = 'stock.count'
export const LOT_RESOURCE = 'stock.lot'

/** Belge numara serileri (base numara serileri ekranından değiştirilebilir). */
export const SEQUENCES = translated({
  receipt: { code: 'stock.receipt', pattern: 'MK-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Mal kabul' },
  delivery: { code: 'stock.delivery', pattern: 'SV-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Sevkiyat' },
  internal: { code: 'stock.internal', pattern: 'TR-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Depo transferi' },
  return: { code: 'stock.return', pattern: 'IA-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Stok iadesi' },
  production: { code: 'stock.production', pattern: 'UH-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Üretim hareketi' },
  package: { code: 'stock.package', pattern: 'KL-{YYYY}-{SEQ:6}', reset: 'yearly', label: 'Koli' },
  adjustment: { code: 'stock.adjustment', pattern: 'DF-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Fire ve düzeltme fişi' },
  count: { code: 'stock.count', pattern: 'SY-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'Stok sayımı' },
} as const)
