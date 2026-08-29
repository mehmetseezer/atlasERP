import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class AuditLog extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare module: string // 'sales', 'product', 'stock', 'contacts', 'base'

  @column()
  declare action: string // 'Oluşturuldu', 'Güncellendi', 'Onaylandı', 'İptal Edildi', 'Ayar Değişikliği'

  @column()
  declare summary: string

  @column()
  declare details: string | null // Esnek string / açıklama

  @column()
  declare entityType: string | null // 'sales_order', 'product', 'contact', 'stock_location', 'settings'

  @column()
  declare entityId: number | null

  @column()
  declare userId: number | null

  @column()
  declare author: string

  @column()
  declare ipAddress: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  /**
   * Statik log oluşturma yardımcısı
   */
  static async log(data: {
    module: string
    action: string
    summary?: string
    description?: string
    details?: string
    entityType?: string
    recordId?: number
    entityId?: number
    author?: string
    userId?: number
  }) {
    try {
      return await this.create({
        module: data.module,
        action: data.action,
        summary: data.summary || data.description || `${data.module} ${data.action}`,
        details: data.details || data.description || null,
        entityType: data.entityType || data.module,
        entityId: data.entityId || data.recordId || null,
        author: data.author || 'Sistem Yöneticisi',
        userId: data.userId || null,
      })
    } catch (e) {
      console.warn('[AuditLog] Log kaydedilemedi:', e)
      return null
    }
  }
}
