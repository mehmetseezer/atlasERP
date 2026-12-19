/** Stok bildirimleri (Modül Kitapçığı stock, "Bildirimler"). */
import { defineCommand } from '@atlas/sdk'

export interface StockAlertsResult {
  readonly expiringLots: number
  readonly lateTransfers: number
  readonly notified: number
}

/**
 * İzin: stock.settings.manage (zamanlanmış iş sistem kimliğiyle çalışır). Son kullanma tarihi
 * yaklaşan lotları ve geciken transfer emirlerini stok ayarlarındaki alıcılara bildirir.
 */
export const SendStockAlerts = defineCommand<Record<string, never>, StockAlertsResult>('stock.send-alerts.v1')
