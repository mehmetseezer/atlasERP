/** Hat fiyatının işe uygulanması, düzenli işlerin açılması ve imzalı irsaliye (ADR-0078). */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { OrderDto } from './order.ts'
import type { RateBasis } from './rate.ts'

export interface OrderRateDto {
  readonly rateId: string
  readonly basis: RateBasis
  readonly price: string
  /** Ağırlık ya da palet eksikse null */
  readonly amount: string | null
}
/** İzin: logistics.order.read. İşin güzergâhına, aracına ve yükleme gününe uyan hat fiyatı; yoksa null. */
export const GetOrderRate = defineQuery<{ readonly id: string }, OrderRateDto | null>('logistics.get-order-rate.v1')

/** İzin: logistics.order.create. Düzenli işin günü gelen işlerini açar; açılan işlerin numaraları döner. */
export const OpenScheduledOrders = defineCommand<{ readonly id: string }, { readonly opened: readonly string[] }>('logistics.open-scheduled-orders.v1')

/** İzin: logistics.order.deliver. İmzalı irsaliyenin döndüğü gün; boş gün kaydı geri alır. */
export const ReceiveOrderPod = defineCommand<{ readonly id: string; readonly version: number; readonly receivedOn?: string }, OrderDto>('logistics.receive-order-pod.v1')
