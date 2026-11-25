import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import '../../app/events.ts'
import type { AddonContext } from '../../app/core/addons/types.ts'
import type { SalesOrderConfirmedPayload, PurchaseOrderConfirmedPayload } from '../../app/events.ts'
import StockMove from './models/stock_move.ts'
import ProductTemplate from '../product/models/product_template.ts'
import stockService from './services/stock_service.ts'
import { coreOutboxWorker } from '../../app/core/events/outbox/outbox_worker.ts'
import { SalesOrderStockConsumer } from './consumers/sales_order_stock_consumer.ts'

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
      await stockService.getSystemLocations()
      console.log(`[atlas:${addon.manifest.slug}] ✓ Varsayılan depo lokasyonları hazır.`)
    } catch (e) {
      console.warn(`[atlas:${addon.manifest.slug}] Lokasyon kurulumu sırasında uyarı:`, e)
    }
  },

  async deactivate({ addon }: AddonContext) {
    console.log(`[atlas:${addon.manifest.slug}] ⏸️ Stok & Depo modülü pasife alındı.`)
  },

  async ready() {
    // Register Outbox event consumer for Sales -> Stock domain integration
    coreOutboxWorker.registerConsumer(new SalesOrderStockConsumer())

    try {
      const emitter = await app.container.make('emitter')

      // ⚡ 1. Satış Siparişi Onayı: Depodan ÇIKIŞ (WH/OUT)
      emitter.on('sales:order_confirmed', async (data: SalesOrderConfirmedPayload) => {
        try {
          const sysLocs = await stockService.getSystemLocations()

          if (data && data.lines && Array.isArray(data.lines)) {
            let mrpService: any = null
            try {
              const mrpMod = await import('../mrp/services/mrp_service.ts')
              mrpService = mrpMod.default
            } catch {
              // MRP modülü yüklü olmayabilir
            }

            // 1. Tüm kalemleri ve kit patlatmalarını transaction öncesi hazırla
            const finalItemsToMove: Array<{ productId: number; productName: string; qty: number }> =
              []

            for (const line of data.lines) {
              let items = [
                { productId: line.productId, productName: line.productName || '', qty: line.qty },
              ]

              if (mrpService && typeof mrpService.explodeKitComponents === 'function') {
                const explosion = await mrpService.explodeKitComponents(line.productId, line.qty)
                if (explosion.isKit && explosion.components.length > 0) {
                  items = explosion.components.map((c: any) => ({
                    productId: c.productId,
                    productName: c.productName,
                    qty: c.qty,
                  }))
                }
              }

              for (const item of items) {
                let pName = (item.productName || '').trim()
                if (!pName || pName === 'İsimsiz Ürün') {
                  const prod = await ProductTemplate.find(item.productId)
                  pName = prod ? prod.name : `Ürün #${item.productId}`
                }
                finalItemsToMove.push({
                  productId: item.productId,
                  productName: pName,
                  qty: item.qty,
                })
              }
            }

            // 2. Transaction içinde yalnızca yazma işlemlerini yap
            await db.transaction(async (trx) => {
              for (const item of finalItemsToMove) {
                await stockService.recordMove(
                  {
                    reference: `WH/OUT/${data.ref}`,
                    productId: item.productId,
                    productName: item.productName,
                    sourceLocationId: sysLocs.internal.id,
                    destinationLocationId: sysLocs.customer.id,
                    quantity: item.qty,
                    status: 'done',
                  },
                  trx
                )
              }
            })
          }

          console.log(
            `[atlas:stock] 🔻 Satış (${data.ref}): ${data.lines.length} kalem ürün depodan çıkışı yapıldı.`
          )
        } catch (err) {
          console.error('[atlas:stock] Hata - Satış stok çıkışı oluşturulamadı:', err)
        }
      })

      // ⚡ 2. Satın Alma Siparişi Onayı: Depoya GİRİŞ / Mal Kabul (WH/IN) 📈
      emitter.on('purchase:order_confirmed', async (data: PurchaseOrderConfirmedPayload) => {
        try {
          const sysLocs = await stockService.getSystemLocations()

          if (data && data.lines && Array.isArray(data.lines)) {
            await db.transaction(async (trx) => {
              for (const line of data.lines) {
                let pName = (line.productName || '').trim()
                if (!pName || pName === 'İsimsiz Ürün') {
                  const prod = await ProductTemplate.find(line.productId)
                  pName = prod ? prod.name : `Ürün #${line.productId}`
                }

                const move = new StockMove()
                move.useTransaction(trx)
                move.reference = `WH/IN/${data.ref}`
                move.productId = line.productId
                move.productName = pName
                move.sourceLocationId = sysLocs.supplier.id
                move.destinationLocationId = sysLocs.internal.id
                move.quantity = line.qty
                move.status = 'done'
                move.scheduledDate = DateTime.now()
                move.doneDate = DateTime.now()
                await move.save()
              }
            })
          }

          console.log(
            `[atlas:stock] 🔺 Satın Alma Mal Kabul (${data.ref}): ${data.lines.length} kalem ürün depoya giriş yaptı!`
          )
        } catch (err) {
          console.error('[atlas:stock] Hata - Satın alma stok girişi oluşturulamadı:', err)
        }
      })
    } catch (err) {
      console.warn('[atlas:stock] Emitter başlatılamadı:', err)
    }
  },
}
