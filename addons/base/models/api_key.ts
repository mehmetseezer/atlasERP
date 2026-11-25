import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { createHash, randomBytes } from 'node:crypto'
import type { ApiScope } from '../../../app/core/api/types.ts'

/**
 * ApiKey modeli
 * Dış entegrasyon ve pazaryeri API erişimi için anahtar yönetimi
 */
export default class ApiKey extends BaseModel {
  static table = 'api_keys'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare uuid: string

  @column()
  declare tenantId: number

  @column()
  declare userId: number | null

  @column()
  declare name: string

  @column()
  declare keyHash: string

  @column()
  declare keyPrefix: string

  /**
   * Scopes JSON olarak saklanır, getter/setter ile dizi olarak erişilir
   */
  @column({
    prepare: (val: ApiScope[]) => JSON.stringify(val),
    consume: (val: string) => {
      try {
        return JSON.parse(val) as ApiScope[]
      } catch {
        return []
      }
    },
  })
  declare scopes: ApiScope[]

  @column()
  declare rateLimitPerMinute: number

  @column()
  declare isActive: boolean

  @column.dateTime()
  declare lastUsedAt: DateTime | null

  @column.dateTime()
  declare expiresAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  /**
   * Yeni API anahtarı üretir.
   * Format: atlas_<32 hex karakter>
   * Dönüş: { plainKey, hash, prefix }
   * Dikkat: plainKey sadece oluşturma anında döner, bir daha erişilemez.
   */
  static generateKey(): { plainKey: string; hash: string; prefix: string } {
    const raw = randomBytes(24).toString('hex') // 48 hex karakter
    const plainKey = `atlas_${raw}`
    const hash = createHash('sha256').update(plainKey).digest('hex')
    const prefix = plainKey.slice(0, 12) // "atlas_XXXXXXXX"
    return { plainKey, hash, prefix }
  }

  /**
   * Verilen plaintext key'i hash'e çevirip karşılaştırır
   */
  static hashKey(plainKey: string): string {
    return createHash('sha256').update(plainKey).digest('hex')
  }

  /**
   * Anahtarın belirtilen scope'a izni var mı?
   */
  hasPermission(scope: ApiScope): boolean {
    if (!this.isActive) return false
    if (this.expiresAt && this.expiresAt < DateTime.now()) return false
    return this.scopes.includes(scope)
  }

  /**
   * Anahtar süresi dolmuş mu?
   */
  get isExpired(): boolean {
    if (!this.expiresAt) return false
    return this.expiresAt < DateTime.now()
  }
}
