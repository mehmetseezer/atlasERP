import app from '@adonisjs/core/services/app'
import { DateTime } from 'luxon'
import '../../app/events.ts'
import type { AddonContext } from '../../app/core/addons/types.ts'
import type { SalesOrderConfirmedPayload } from '../../app/events.ts'
import StockMove from './models/stock_move.ts'
import StockLocation from './models/stock_location.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Stock models registered`)
  },

  boot({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ✓ Stock module booted`)
  },

  async activate({ addon, runMigrations }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] 🚀 Stok & Depo modülü aktif edildi!`)

    // Geliştirici isteğe bağlı olarak migrasyonları tetikler
    if (runMigrations) {
      const migrations = await runMigrations()
      if (migrations.length > 0) {
        console.log(`[atlas:${addon.manifest.slug}] ✓ ${migrations.length} migrasyon uygulandı.`)
      }
    }

    try {
      await StockLocation.firstOrCreate(
        { id: 1 },
        { id: 1, name: 'Ana Depo (Merkez)', code: 'WH-MAIN', type: 'internal' }
      )
      await StockLocation.firstOrCreate(
        { id: 2 },
        { id: 2, name: 'Müşteri Teslimat Lokasyonu', code: 'CUSTOMER-OUT', type: 'customer' }
      )
      console.log(`[atlas:${addon.manifest.slug}] ✓ Varsayılan depo lokasyonları hazır.`)
    } catch (e) {
      console.warn(`[atlas:${addon.manifest.slug}] Lokasyon kurulumu sırasında uyarı:`, e)
    }
  },

  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Stok & Depo modülü pasife alındı.`)
  },

  async ready() {
    try {
      const emitter = await app.container.make('emitter')

      // ⚡ Inter-Addon Event Listener: Automatically execute stock movement when sales order is confirmed
      emitter.on('sales:order_confirmed', async (data: SalesOrderConfirmedPayload) => {
        try {
          // Ensure default source & destination locations exist
          let srcLoc = await StockLocation.find(1)
          if (!srcLoc) {
            srcLoc = await StockLocation.create({
              id: 1,
              name: 'Ana Depo (Merkez)',
              code: 'WH-MAIN',
              type: 'internal',
            })
          }

          let destLoc = await StockLocation.find(2)
          if (!destLoc) {
            destLoc = await StockLocation.create({
              id: 2,
              name: 'Müşteri Teslimat Lokasyonu',
              code: 'CUSTOMER-OUT',
              type: 'customer',
            })
          }

          if (data && data.lines && Array.isArray(data.lines)) {
            for (const line of data.lines) {
              await StockMove.create({
                reference: `WH/OUT/${data.ref}`,
                productId: line.productId,
                productName: line.productName,
                sourceLocationId: 1,
                destinationLocationId: 2,
                quantity: line.qty,
                status: 'done',
                scheduledDate: DateTime.now(),
                doneDate: DateTime.now(),
              })
            }
          }

          console.log(`[atlas:stock] ✓ Satış siparişi (${data.ref}) için depodan ${data.lines.length} kalem ürün çıkışı kaydedildi.`)
        } catch (err) {
          console.error('[atlas:stock] Hata - Stok hareketi oluşturulamadı:', err)
        }
      })
    } catch (err) {
      console.warn('[atlas:stock] Emitter başlatılamadı:', err)
    }
  },
}