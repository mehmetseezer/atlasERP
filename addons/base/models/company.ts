import { DateTime } from 'luxon'
import { BaseModel, column, manyToMany, belongsTo } from '@adonisjs/lucid/orm'
import type { ManyToMany, BelongsTo } from '@adonisjs/lucid/types/relations'
import User from './user.ts'
import Tenant from './tenant.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class Company extends BaseModel {
  static table = 'companies'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'tenant_id' })
  declare tenantId: number | null

  @column()
  declare name: string

  @column()
  declare code: string // 'MAIN', 'BRANCH_1'

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Tenant, { foreignKey: 'tenantId' })
  declare tenant: BelongsTo<typeof Tenant>

  @manyToMany(() => User, {
    pivotTable: 'user_companies',
    pivotForeignKey: 'company_id',
    pivotRelatedForeignKey: 'user_id',
  })
  declare users: ManyToMany<typeof User>
}
