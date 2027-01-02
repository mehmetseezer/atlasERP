/** Bir işin birden çok araçla taşınması: ayaklar (ADR-0076). Her ayak, ana işe bağlı bir taşıma işidir. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { DeliveryResult, OrderDto, OrderGoodsLine, OrderLegKind } from './order.ts'

/** Ayakta yapılan iş */
export const OrderLegKindOptions = translated([
  { value: 'collect', label: 'Ön taşıma' },
  { value: 'main', label: 'Teslimat' },
  { value: 'return', label: 'Dönüş' },
] as const satisfies ReadonlyArray<{ value: OrderLegKind; label: string }>)

export interface SplitOrderInput {
  /** Ayaksız iş ya da bölünecek ayak */
  readonly id: string
  readonly version: number
  /**
   * `transfer`: yük yolda bir yerde (depo, aktarma noktası, arızalanan aracın yeri) başka araca geçer.
   * `share`: yük iki araca bölünür. `return`: teslim edilmeyen ya da iade edilen yük geri döner.
   */
  readonly mode: 'transfer' | 'share' | 'return'
  /** transfer: aktarma yeri; return: dönüş yeri */
  readonly place?: string
  readonly address?: string
  readonly contact?: string
  /** transfer: yükün aktarma yerine varacağı gün; return: geri alınacağı gün */
  readonly on?: string
  /** transfer: aktarma yerinden çıkış günü; verilmezse varış günü */
  readonly departOn?: string
  /** Aktarma ya da dönüş yeri kendi depomuzsa; giriş ve çıkış kaydı açılır */
  readonly warehouseId?: string
  /** Depoya girecek mallar; share: yeni araca yüklenecek mallar */
  readonly goods?: readonly OrderGoodsLine[]
  /** share ve return: yeni ayağın yükü */
  readonly weightKg?: string
  readonly pallets?: number
}
/** İzin: logistics.order.plan. Yeni ayağı açar ve döner; ayaksız iş önce ana işe dönüşür. */
export const SplitOrder = defineCommand<SplitOrderInput, OrderDto>('logistics.split-order.v1')
/** İzin: logistics.order.plan. Hiçbir ayağına araç verilmemiş işi yeniden tek parça yapar. */
export const MergeOrder = defineCommand<{ readonly id: string; readonly version: number }, OrderDto>('logistics.merge-order.v1')
/** İzin: logistics.order.read. Ana işin ayakları, gidiş sırasıyla. */
export const ListOrderLegs = defineQuery<{ readonly id: string }, OrderDto[]>('logistics.list-order-legs.v1')

/** İzin: logistics.order.deliver. Yoldaki işin ara durağını sonucuyla kapatır. */
export const DeliverStop = defineCommand<
  { readonly id: string; readonly version: number; /** Listedeki sırası, 0'dan */ readonly index: number; readonly result: DeliveryResult; readonly deliveredTo?: string; readonly note?: string },
  OrderDto
>('logistics.deliver-stop.v1')
