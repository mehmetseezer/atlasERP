import { DateTime } from 'luxon'
import { BaseModel, column, hasMany, belongsTo } from '@adonisjs/lucid/orm'
import type { HasMany, BelongsTo } from '@adonisjs/lucid/types/relations'
import PartnerAddress from './partner_address.ts'
import Company from './company.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class Partner extends BaseModel {
  static table = 'partners'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'is_company' })
  declare isCompany: boolean

  @column({ columnName: 'parent_id' })
  declare parentId: number | null

  @column()
  declare type: 'contact' | 'invoice' | 'delivery' | 'other'

  @column()
  declare email: string | null

  @column()
  declare phone: string | null

  @column()
  declare website: string | null

  @column()
  declare vat: string | null // Vergi No / TC Kimlik No

  @column({ columnName: 'is_customer' })
  declare isCustomer: boolean

  @column({ columnName: 'is_supplier' })
  declare isSupplier: boolean

  @column({ columnName: 'use_credit_limit' })
  declare useCreditLimit: boolean

  @column.dateTime({ columnName: 'deleted_at', consume: (v) => safeDateTime(v) })
  declare deletedAt: DateTime | null

  @column({ columnName: 'credit_limit' })
  declare creditLimit: number

  @column({ columnName: 'company_id' })
  declare companyId: number | null // null = Global Partner

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => PartnerAddress, { foreignKey: 'partnerId' })
  declare addresses: HasMany<typeof PartnerAddress>

  @belongsTo(() => Partner, { foreignKey: 'parentId' })
  declare parent: BelongsTo<typeof Partner>

  @hasMany(() => Partner, { foreignKey: 'parentId' })
  declare children: HasMany<typeof Partner>

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>

  /**
   * Resolve default invoice address
   */
  async getDefaultInvoiceAddress(): Promise<PartnerAddress | null> {
    const list = this.addresses || (await PartnerAddress.query().where('partner_id', this.id))
    const invoice = list.find((a) => a.type === 'invoice' && a.isDefault)
    if (invoice) return invoice
    const anyInvoice = list.find((a) => a.type === 'invoice')
    if (anyInvoice) return anyInvoice
    return list[0] || null
  }

  /**
   * Resolve default delivery address
   */
  async getDefaultDeliveryAddress(): Promise<PartnerAddress | null> {
    const list = this.addresses || (await PartnerAddress.query().where('partner_id', this.id))
    const delivery = list.find((a) => a.type === 'delivery' && a.isDefault)
    if (delivery) return delivery
    const anyDelivery = list.find((a) => a.type === 'delivery')
    if (anyDelivery) return anyDelivery
    return list[0] || null
  }
}
