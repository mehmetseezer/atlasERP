import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HelpdeskTicket from './helpdesk_ticket.ts'

export type CsmCaseType = 'incident' | 'request' | 'complaint' | 'maintenance'
export type CsmBpfStage = 'identify' | 'research' | 'resolve'

export default class CsmCaseProfile extends BaseModel {
  static table = 'csm_case_profiles'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'work_item_id' })
  declare workItemId: number

  @column({ columnName: 'case_type' })
  declare caseType: CsmCaseType

  @column({ columnName: 'is_major_case', consume: (v) => Boolean(v) })
  declare isMajorCase: boolean

  @column({ columnName: 'resolution_code' })
  declare resolutionCode: string | null

  @column({ columnName: 'root_cause' })
  declare rootCause: string | null

  @column({ columnName: 'billable_minutes' })
  declare billableMinutes: number

  @column({ columnName: 'escalation_level' })
  declare escalationLevel: number

  @column({ columnName: 'bpf_stage' })
  declare bpfStage: CsmBpfStage

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HelpdeskTicket, { foreignKey: 'workItemId' })
  declare workItem: BelongsTo<typeof HelpdeskTicket>
}
