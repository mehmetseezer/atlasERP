import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, manyToMany, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, ManyToMany, HasMany } from '@adonisjs/lucid/types/relations'
import hash from '@adonisjs/core/services/hash'
import { compose } from '@adonisjs/core/helpers'
import { withAuthFinder } from '@adonisjs/auth/mixins/lucid'
import Company from './company.ts'
import Role from './role.ts'
import UserRole from './user_role.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

const AuthBase = compose(
  BaseModel,
  withAuthFinder(() => hash.use(), { uids: ['email'], passwordColumnName: 'password' })
)

export default class User extends AuthBase {
  static table = 'users'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'full_name' })
  declare fullName: string | null

  @column()
  declare email: string

  @column({ serializeAs: null })
  declare password: string

  @column({ columnName: 'is_superuser' })
  declare isSuperuser: boolean

  @column()
  declare status: 'active' | 'inactive' | 'suspended'

  @column({ columnName: 'default_company_id' })
  declare defaultCompanyId: number | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @column.dateTime({ columnName: 'deleted_at', consume: (v) => safeDateTime(v) })
  declare deletedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'defaultCompanyId' })
  declare defaultCompany: BelongsTo<typeof Company>

  @manyToMany(() => Company, {
    pivotTable: 'user_companies',
    pivotForeignKey: 'user_id',
    pivotRelatedForeignKey: 'company_id',
  })
  declare allowedCompanies: ManyToMany<typeof Company>

  @manyToMany(() => Role, {
    pivotTable: 'user_roles',
    pivotForeignKey: 'user_id',
    pivotRelatedForeignKey: 'role_id',
    pivotColumns: ['company_id'],
  })
  declare roles: ManyToMany<typeof Role>

  @hasMany(() => UserRole, { foreignKey: 'userId' })
  declare roleAssignments: HasMany<typeof UserRole>

  get initials(): string {
    const [first, last] = this.fullName ? this.fullName.split(' ') : this.email.split('@')
    if (first && last) {
      return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
    }
    return `${first.slice(0, 2)}`.toUpperCase()
  }

  get isActive(): boolean {
    return this.status === 'active'
  }
}
