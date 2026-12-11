import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export type CalibrationStatus = 'valid' | 'due_soon' | 'overdue' | 'out_of_service'

export const CALIBRATION_STATUS_META: Record<
  CalibrationStatus,
  { label: string; badgeColor: string }
> = {
  valid: { label: 'Geçerli', badgeColor: 'emerald' },
  due_soon: { label: 'Süresi Yaklaşıyor', badgeColor: 'amber' },
  overdue: { label: 'Süresi Dolmuş', badgeColor: 'rose' },
  out_of_service: { label: 'Servis Dışı', badgeColor: 'neutral' },
}

export default class QualityCalibration extends BaseModel {
  static table = 'quality_calibrations'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'equipment_code' })
  declare equipmentCode: string

  @column({ columnName: 'equipment_name' })
  declare equipmentName: string

  @column({ columnName: 'serial_number' })
  declare serialNumber: string | null

  @column()
  declare location: string | null

  @column({ columnName: 'calibration_interval_days' })
  declare calibrationIntervalDays: number

  @column({ columnName: 'last_calibrated_on' })
  declare lastCalibratedOn: string

  @column({ columnName: 'next_due_on' })
  declare nextDueOn: string

  @column({ columnName: 'certificate_no' })
  declare certificateNo: string | null

  @column({ columnName: 'calibrated_by' })
  declare calibratedBy: string | null

  @column()
  declare status: CalibrationStatus

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  get statusMeta() {
    return CALIBRATION_STATUS_META[this.status] || CALIBRATION_STATUS_META.valid
  }
}
