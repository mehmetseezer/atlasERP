import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'

export default class ResetData extends BaseCommand {
  static commandName = 'data:reset'
  static description = 'Kullanıcı hesapları hariç tüm operasyonel verileri (siparişler, faturalar, stoklar, cariler, loglar) temizler'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.boolean({ description: 'Kullanıcı hesaplarını koru (Varsayılan: true)', default: true })
  declare keepUsers: boolean

  @flags.boolean({ description: 'Sıfırlamadan sonra standart demo verileri tekrar yükle', default: false })
  declare seed: boolean

  async run() {
    this.logger.info('🧹 Atlas ERP veritabanı operasyonel verileri sıfırlanıyor...')

    const tablesToClear = [
      'hr_leaves',
      'hr_employees',
      'hr_departments',
      'crm_leads',
      'manufacturing_order_lines',
      'manufacturing_orders',
      'bom_lines',
      'boms',
      'invoice_payments',
      'invoice_lines',
      'invoices',
      'purchase_order_lines',
      'purchase_orders',
      'sales_order_lines',
      'sales_orders',
      'stock_moves',
      'product_templates',
      'product_categories',
      'contacts',
      'audit_logs',
    ]

    try {
      await db.transaction(async (trx) => {
        // Foreign key kontrollerini geçici olarak kapat
        await trx.rawQuery('PRAGMA foreign_keys = OFF;')

        for (const table of tablesToClear) {
          try {
            await trx.rawQuery(`DELETE FROM ${table};`)
            this.logger.success(`✓ "${table}" tablosu temizlendi.`)
          } catch {
            // Tablo henüz mevcut olmayabilir
          }
        }

        // SQLite auto-increment sayaçlarını sıfırla
        try {
          for (const table of tablesToClear) {
            await trx.rawQuery(`DELETE FROM sqlite_sequence WHERE name = '${table}';`)
          }
        } catch {
          // sqlite_sequence yoksa sorun değil
        }

        // Foreign key kontrollerini tekrar aç
        await trx.rawQuery('PRAGMA foreign_keys = ON;')
      })

      const userCount = await db.from('users').count('* as total')
      this.logger.info(`👤 Kullanıcı hesapları korundu: Toplam ${userCount[0].total} kullanıcı aktif.`)

      if (this.seed) {
        this.logger.info('🌱 Demo veriler yeniden yükleniyor...')
        const { default: InitSeeder } = await import('../database/seeders/init_seeder.ts')
        const seeder = new InitSeeder(db.connection())
        await seeder.run()
        this.logger.success('✅ Demo veriler başarıyla yüklendi!')
      }

      this.logger.success('🎉 Operasyonel veritabanı sıfırlama işlemi başarıyla tamamlandı!')
      this.logger.info('💡 Artık tarayıcınızdan yepyeni ve temiz sipariş/stok/fatura süreçlerini başlatabilirsiniz.')
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error)
      this.logger.error(`Sıfırlama sırasında hata oluştu: ${msg}`)
    }
  }
}
