import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('invoices', (table) => {
      table.string('uuid', 36).nullable() // ETTN (Evrensel Tekil Tanımlayıcı)
      table.string('profile_id', 30).defaultTo('TICARIFATURA') // TICARIFATURA, TEMELFATURA, EARSIVFATURA
      table.string('invoice_type_code', 20).defaultTo('SATIS') // SATIS, IADE, TEVKIFAT, ISTISNA
    })
  }

  async down() {
    this.schema.alterTable('invoices', (table) => {
      table.dropColumn('invoice_type_code')
      table.dropColumn('profile_id')
      table.dropColumn('uuid')
    })
  }
}
