import { BaseModel, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { ContactType } from '../constants.ts'

export default class Contact extends BaseModel {
  static table = 'contacts'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare company: string | null

  @column()
  declare type: ContactType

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

  @column({ columnName: 'use_credit_limit', consume: (v) => Boolean(v) })
  declare useCreditLimit: boolean

  @column({ columnName: 'credit_limit' })
  declare creditLimit: number

  @column()
  declare isCustomer: boolean

  @column()
  declare isSupplier: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime
}
