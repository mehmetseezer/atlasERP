import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import CrmLead from './crm_lead.ts'

export type StakeholderStance = 'champion' | 'neutral' | 'blocker'

export default class CrmLeadStakeholder extends BaseModel {
  static table = 'crm_lead_stakeholders'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'lead_id' })
  declare leadId: number

  @column({ columnName: 'full_name' })
  declare fullName: string

  @column({ columnName: 'role_title' })
  declare roleTitle: string | null

  @column()
  declare email: string | null

  @column()
  declare phone: string | null

  @column()
  declare stance: StakeholderStance | string

  @column({ columnName: 'is_decision_maker' })
  declare isDecisionMaker: boolean

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => CrmLead, { foreignKey: 'leadId' })
  declare lead: BelongsTo<typeof CrmLead>

  get stanceMeta(): { label: string; bgClass: string; textClass: string } {
    if (this.stance === 'champion') {
      return {
        label: 'Destekçi',
        bgClass: 'bg-[#dff6dd] dark:bg-[#107c10]/20',
        textClass: 'text-[#107c10] dark:text-[#6ccb5f]',
      }
    }
    if (this.stance === 'blocker') {
      return {
        label: 'Engelleyici',
        bgClass: 'bg-[#fde7e9] dark:bg-[#c50f1f]/20',
        textClass: 'text-[#c50f1f] dark:text-[#ff99a4]',
      }
    }
    return {
      label: 'Nötr',
      bgClass: 'bg-[#f3f4f6] dark:bg-white/[0.08]',
      textClass: 'text-[#374151] dark:text-[#d6d6d6]',
    }
  }
}
