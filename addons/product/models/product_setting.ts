import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { DEFAULT_PRODUCT_PARAMETERS } from '../domain/constants.ts'

export default class ProductSetting extends BaseModel {
  static table = 'product_settings'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare key: string

  @column()
  declare value: string | null

  @column({ columnName: 'updated_by' })
  declare updatedBy: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  static async getAllParameters(): Promise<Record<string, string>> {
    try {
      const rows = await this.query()
      const map: Record<string, string> = { ...DEFAULT_PRODUCT_PARAMETERS }
      for (const r of rows) {
        if (r.value !== null && r.value !== undefined) {
          map[r.key] = r.value
        }
      }
      return map
    } catch {
      return { ...DEFAULT_PRODUCT_PARAMETERS }
    }
  }

  static async setMany(entries: Record<string, string>, updatedBy?: string | null): Promise<void> {
    for (const [key, value] of Object.entries(entries)) {
      const existing = await this.findBy('key', key)
      if (existing) {
        existing.value = value
        existing.updatedBy = updatedBy || null
        await existing.save()
      } else {
        await this.create({ key, value, updatedBy: updatedBy || null })
      }
    }
  }
}
