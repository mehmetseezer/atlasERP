import { BaseModel, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'

export default class Contact extends BaseModel {
  static table = 'contacts'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare company: string | null

  @column()
  declare type: 'individual' | 'company'

  @column()
  declare email: string | null

  @column()
  declare phone: string | null

  @column()
  declare city: string | null

  @column()
  declare address: string | null

  @column()
  declare website: string | null

  @column()
  declare taxId: string | null

  @column()
  declare tags: string | null

  @column()
  declare notes: string | null

  @column()
  declare isCustomer: boolean

  @column()
  declare isSupplier: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}
