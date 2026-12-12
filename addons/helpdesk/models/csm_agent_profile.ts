import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export type CsmAgentPresence = 'available' | 'busy' | 'away' | 'offline' | 'wrap_up'

export interface CsmAgentSkill {
  name: string
  level: number // 1..5
}

export default class CsmAgentProfile extends BaseModel {
  static table = 'csm_agent_profiles'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare userId: number | null

  @column()
  declare employeeId: number | null

  @column()
  declare displayName: string

  @column()
  declare email: string | null

  @column()
  declare department: string | null

  @column()
  declare team: string | null

  @column()
  declare skillsJson: string

  @column()
  declare categoriesJson: string

  @column()
  declare productsJson: string

  @column()
  declare languagesJson: string

  @column()
  declare maxCapacity: number

  @column()
  declare currentWorkload: number

  @column()
  declare presenceStatus: CsmAgentPresence

  @column.dateTime()
  declare presenceChangedAt: DateTime | null

  @column.dateTime()
  declare lastAssignedAt: DateTime | null

  @column()
  declare isEligible: boolean

  @column()
  declare isActive: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  get skills(): CsmAgentSkill[] {
    try {
      const parsed = JSON.parse(this.skillsJson || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  get categories(): string[] {
    try {
      const parsed = JSON.parse(this.categoriesJson || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  get languages(): string[] {
    try {
      const parsed = JSON.parse(this.languagesJson || '["tr"]')
      return Array.isArray(parsed) ? parsed : ['tr']
    } catch {
      return ['tr']
    }
  }

  get utilizationPct(): number {
    if (!this.maxCapacity || this.maxCapacity <= 0) return 100
    return Math.min(100, Math.round((this.currentWorkload / this.maxCapacity) * 100))
  }
}
