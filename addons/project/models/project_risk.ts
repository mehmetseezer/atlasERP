import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Project from './project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'

export type RaidEntryType = 'risk' | 'issue' | 'change_request' | 'decision'
export type RaidStatus = 'open' | 'mitigating' | 'escalated' | 'closed'

export const RAID_TYPE_META: Record<RaidEntryType, { label: string; badgeColor: string }> = {
  risk: { label: 'Risk', badgeColor: 'amber' },
  issue: { label: 'Sorun', badgeColor: 'rose' },
  change_request: { label: 'Değişiklik Talebi', badgeColor: 'purple' },
  decision: { label: 'Karar Kaydı', badgeColor: 'blue' },
}

export const RAID_STATUS_META: Record<RaidStatus, { label: string; badgeColor: string }> = {
  open: { label: 'Açık', badgeColor: 'rose' },
  mitigating: { label: 'Önlem Sürecinde', badgeColor: 'amber' },
  escalated: { label: 'Üst Yönetimde', badgeColor: 'purple' },
  closed: { label: 'Kapalı', badgeColor: 'emerald' },
}

export default class ProjectRisk extends BaseModel {
  static table = 'project_risks'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column({ columnName: 'owner_id' })
  declare ownerId: number | null

  @column()
  declare code: string

  @column({ columnName: 'entry_type' })
  declare entryType: RaidEntryType

  @column()
  declare title: string

  @column()
  declare probability: number

  @column()
  declare impact: number

  @column({ columnName: 'financial_impact' })
  declare financialImpact: number

  @column()
  declare status: RaidStatus

  @column({ columnName: 'mitigation_plan' })
  declare mitigationPlan: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => HrEmployee, { foreignKey: 'ownerId' })
  declare owner: BelongsTo<typeof HrEmployee>

  get score(): number {
    return Math.max(1, Math.min(25, Number(this.probability || 1) * Number(this.impact || 1)))
  }

  get severityMeta(): { label: string; badgeColor: string } {
    const s = this.score
    if (s >= 17) return { label: 'Kritik (' + s + ')', badgeColor: 'rose' }
    if (s >= 12) return { label: 'Yüksek (' + s + ')', badgeColor: 'amber' }
    if (s >= 6) return { label: 'Orta (' + s + ')', badgeColor: 'blue' }
    return { label: 'Düşük (' + s + ')', badgeColor: 'emerald' }
  }

  get typeMeta() {
    return RAID_TYPE_META[this.entryType] || RAID_TYPE_META.risk
  }

  get statusMeta() {
    return RAID_STATUS_META[this.status] || RAID_STATUS_META.open
  }
}
