/**
 * Dış API Gateway & Pazaryeri Webhook Motoru — Tip Tanımları
 * Atlas ERP ticari katmanı
 */

/** Mevcut API kapsam listesi */
export type ApiScope =
  | 'sales:read'
  | 'sales:write'
  | 'invoicing:read'
  | 'invoicing:write'
  | 'stock:read'
  | 'stock:write'
  | 'admin:read'
  | 'admin:write'

/** Webhook tetikleyici olay türleri */
export type WebhookEvent =
  | 'invoice.created'
  | 'invoice.sent'
  | 'invoice.cancelled'
  | 'sales_order.confirmed'
  | 'sales_order.cancelled'
  | 'payment.received'
  | 'stock.low_alert'
  | 'tenant.plan_changed'

/** API anahtarı bağlam nesnesi — middleware'in ctx'e eklediği */
export interface ApiKeyContext {
  keyId: number
  keyPrefix: string
  tenantId: number
  userId: number | null
  scopes: ApiScope[]
  rateLimitPerMinute: number
}

/** Webhook gönderim sonucu */
export interface WebhookDeliveryResult {
  webhookId: number
  success: boolean
  statusCode: number | null
  durationMs: number
  errorMessage?: string
}

/** API anahtarı oluşturma seçenekleri */
export interface CreateApiKeyOptions {
  tenantId: number
  userId?: number
  name: string
  scopes: ApiScope[]
  rateLimitPerMinute?: number
  expiresInDays?: number
}

/** createApiKey dönüş değeri — plaintext key YALNIZCA burada döner */
export interface ApiKeyCreationResult {
  plainKey: string
  prefix: string
  model: import('../../../addons/base/models/api_key.ts').default
}
