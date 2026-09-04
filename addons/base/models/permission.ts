import { DateTime } from 'luxon'
import { BaseModel, column, manyToMany } from '@adonisjs/lucid/orm'
import type { ManyToMany } from '@adonisjs/lucid/types/relations'
import Role from './role.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class Permission extends BaseModel {
  static table = 'permissions'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string // '<addon>.<resource>.<action>', e.g. 'sales.order.confirm'

  @column()
  declare addon: string

  @column()
  declare category: string

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @manyToMany(() => Role, {
    pivotTable: 'role_permissions',
    pivotForeignKey: 'permission_id',
    pivotRelatedForeignKey: 'role_id',
  })
  declare roles: ManyToMany<typeof Role>

  /**
   * Enforces global permission naming format: <addon>.<resource>.<action>
   */
  static validateCode(code: string): boolean {
    const parts = code.split('.')
    return parts.length >= 3 && parts.every((p) => p.trim().length > 0)
  }
}
