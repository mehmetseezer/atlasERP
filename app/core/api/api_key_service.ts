import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import ApiKey from '../../../addons/base/models/api_key.ts'
import type { ApiScope, CreateApiKeyOptions, ApiKeyCreationResult } from './types.ts'

/**
 * API Anahtar Servisi
 * Üretim, doğrulama, iptal ve listeleme işlemleri
 */
export class ApiKeyService {
  /**
   * Yeni API anahtarı oluşturur.
   * Plaintext key YALNIZCA dönüş objesinde bulunur — DB'ye yazılmaz.
   */
  async createApiKey(opts: CreateApiKeyOptions): Promise<ApiKeyCreationResult> {
    const { plainKey, hash, prefix } = ApiKey.generateKey()

    let expiresAt: DateTime | null = null
    if (opts.expiresInDays && opts.expiresInDays > 0) {
      expiresAt = DateTime.now().plus({ days: opts.expiresInDays })
    }

    const model = await ApiKey.create({
      uuid: randomUUID(),
      tenantId: opts.tenantId,
      userId: opts.userId ?? null,
      name: opts.name,
      keyHash: hash,
      keyPrefix: prefix,
      scopes: opts.scopes,
      rateLimitPerMinute: opts.rateLimitPerMinute ?? 60,
      isActive: true,
      expiresAt,
    })

    return { plainKey, prefix, model }
  }

  /**
   * Plaintext bearer token'ı doğrular.
   * Geçersiz/süresi dolmuş/pasif ise null döner.
   */
  async verifyApiKey(plainKey: string): Promise<ApiKey | null> {
    if (!plainKey.startsWith('atlas_')) return null

    const hash = ApiKey.hashKey(plainKey)
    const key = await ApiKey.query().where('key_hash', hash).where('is_active', true).first()

    if (!key) return null
    if (key.isExpired) return null

    // Son kullanım zamanını güncelle (asenkron, response'u bloklama)
    key
      .merge({ lastUsedAt: DateTime.now() })
      .save()
      .catch(() => {})

    return key
  }

  /**
   * API anahtarını pasif hale getirir
   */
  async revokeApiKey(id: number): Promise<void> {
    await ApiKey.query().where('id', id).update({ is_active: false })
  }

  /**
   * Belirli tenant'ın tüm API anahtarlarını listeler
   */
  async listApiKeys(tenantId: number): Promise<ApiKey[]> {
    return ApiKey.query().where('tenant_id', tenantId).orderBy('created_at', 'desc')
  }

  /**
   * Tüm aktif kapsamları döndürür (UI / dökümantasyon için)
   */
  availableScopes(): ApiScope[] {
    return [
      'sales:read',
      'sales:write',
      'invoicing:read',
      'invoicing:write',
      'stock:read',
      'stock:write',
      'admin:read',
      'admin:write',
    ]
  }
}

export const apiKeyService = new ApiKeyService()
export default apiKeyService
