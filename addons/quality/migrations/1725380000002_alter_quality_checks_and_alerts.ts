import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Bu migration artık gerekli değildir.
 * 1725380000000_create_quality_control_tables.ts migration'ı zaten tüm alanları
 * quality_checks ve quality_alerts tablolarında tanımlamaktadır.
 * Migration sıralaması tutarlılığı için dosya korunmaktadır.
 */
export default class extends BaseSchema {
  async up() {
    // no-op: all columns already created in 1725380000000_create_quality_control_tables.ts
  }

  async down() {
    // no-op
  }
}
