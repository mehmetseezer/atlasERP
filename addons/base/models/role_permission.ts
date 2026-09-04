import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Role from './role.ts'
import Permission from './permission.ts'

export default class RolePermission extends BaseModel {
  static table = 'role_permissions'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'role_id' })
  declare roleId: number

  @column({ columnName: 'permission_id' })
  declare permissionId: number

  @belongsTo(() => Role, { foreignKey: 'roleId' })
  declare role: BelongsTo<typeof Role>

  @belongsTo(() => Permission, { foreignKey: 'permissionId' })
  declare permission: BelongsTo<typeof Permission>
}
