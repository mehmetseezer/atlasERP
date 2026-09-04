import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Bu migration artık gerekli değildir.
 * use_expiration_date, shelf_life_days, alert_days, removal_days sütunları
 * şimdi doğrudan 002_create_product_templates.ts migration'ında tanımlanmıştır.
 * Migration sıralaması tutarlılığı için dosya korunmaktadır.
 */
export default class extends BaseSchema {
  protected tableName = 'product_templates'

  async up() {
    // Sütunlar artık 002_create_product_templates.ts'de oluşturulmaktadır
    // Bu migration, önceki alterTable sorununu çözmek için no-op bırakılmıştır
    // SQLite uyumluluğu için herhangi bir değişiklik yapılmamaktadır
  }

  async down() {
    // no-op
  }
}
