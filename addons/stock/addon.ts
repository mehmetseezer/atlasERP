import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import '../../app/events.ts'
import type { AddonContext } from '../../app/core/addons/types.ts'
import type { SalesOrderConfirmedPayload, PurchaseOrderConfirmedPayload } from '../../app/events.ts'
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
      await StockLocation.firstOrCreate(
        { id: 3 },
        { id: 3, name: 'Tedarikçi Giriş Lokasyonu', code: 'SUPPLIER-IN', type: 'supplier' }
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

      // ⚡ 1. Satış Siparişi Onayı: Depodan ÇIKIŞ (WH/OUT)
      emitter.on('sales:order_confirmed', async (data: SalesOrderConfirmedPayload) => {
        try {
          await StockLocation.firstOrCreate(
            { id: 1 },
            { id: 1, name: 'Ana Depo (Merkez)', code: 'WH-MAIN', type: 'internal' }
          )
          await StockLocation.firstOrCreate(
            { id: 2 },
            { id: 2, name: 'Müşteri Teslimat Lokasyonu', code: 'CUSTOMER-OUT', type: 'customer' }
          )

          if (data && data.lines && Array.isArray(data.lines)) {
            await db.transaction(async (trx) => {
              for (const line of data.lines) {
                const move = new StockMove()
                move.useTransaction(trx)
                move.reference = `WH/OUT/${data.ref}`
                move.productId = line.productId
                move.productName = line.productName
                move.sourceLocationId = 1
                move.destinationLocationId = 2
                move.quantity = line.qty
                move.status = 'done'
                move.scheduledDate = DateTime.now()
                move.doneDate = DateTime.now()
                await move.save()
              }
            })
          }

          console.log(`[atlas:stock] 🔻 Satış (${data.ref}): ${data.lines.length} kalem ürün depodan çıkışı yapıldı.`)
        } catch (err) {
          console.error('[atlas:stock] Hata - Satış stok çıkışı oluşturulamadı:', err)
        }
      })

      // ⚡ 2. Satın Alma Siparişi Onayı: Depoya GİRİŞ / Mal Kabul (WH/IN) 📈
      emitter.on('purchase:order_confirmed', async (data: PurchaseOrderConfirmedPayload) => {
        try {
          await StockLocation.firstOrCreate(
            { id: 1 },
            { id: 1, name: 'Ana Depo (Merkez)', code: 'WH-MAIN', type: 'internal' }
          )
          await StockLocation.firstOrCreate(
            { id: 3 },
            { id: 3, name: 'Tedarikçi Giriş Lokasyonu', code: 'SUPPLIER-IN', type: 'supplier' }
          )

          if (data && data.lines && Array.isArray(data.lines)) {
            await db.transaction(async (trx) => {
              for (const line of data.lines) {
                const move = new StockMove()
                move.useTransaction(trx)
                move.reference = `WH/IN/${data.ref}`
                move.productId = line.productId
                move.productName = line.productName
                move.sourceLocationId = 3 // Tedarikçi
                move.destinationLocationId = 1 // Ana Depo
                move.quantity = line.qty
                move.status = 'done'
                move.scheduledDate = DateTime.now()
                move.doneDate = DateTime.now()
                await move.save()
              }
            })
          }

          console.log(`[atlas:stock] 🔺 Satın Alma Mal Kabul (${data.ref}): ${data.lines.length} kalem ürün depoya giriş yaptı!`)
        } catch (err) {
          console.error('[atlas:stock] Hata - Satın alma stok girişi oluşturulamadı:', err)
        }
      })
    } catch (err) {
      console.warn('[atlas:stock] Emitter başlatılamadı:', err)
    }
  },
}