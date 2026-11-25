import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { WebhookEvent } from '../../../app/core/api/types.ts'

/**
 * Webhook modeli
 * Dış sistemlere bildirim gönderimi için webhook tanımları
 */
export default class Webhook extends BaseModel {
  static table = 'webhooks'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare tenantId: number

  @column()
  declare name: string

  @column()
  declare url: string

  @column({
    prepare: (val: WebhookEvent[]) => JSON.stringify(val),
    consume: (val: string) => {
      try {
        return JSON.parse(val) as WebhookEvent[]
      } catch {
        return []
      }
    },
  })
  declare events: WebhookEvent[]

  @column()
  declare secret: string

  @column()
  declare isActive: boolean

  @column()
  declare failureCount: number

  @column.dateTime()
  declare lastTriggeredAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  /**
   * Bu webhook belirtilen olayı dinliyor mu?
   */
  hasEvent(eventName: WebhookEvent): boolean {
    return this.isActive && this.events.includes(eventName)
  }
}
