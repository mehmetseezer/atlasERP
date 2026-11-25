import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { apiKeyService } from '../core/api/api_key_service.ts'
import { rateLimiter } from '../core/api/rate_limiter.ts'
import type { ApiScope } from '../core/api/types.ts'
import Tenant from '../../addons/base/models/tenant.ts'

/**
 * External API Gateway authentication & sliding-window rate-limit middleware.
 * Validates `Authorization: Bearer atlas_...` header.
 */
export default class ApiAuthMiddleware {
  async handle(ctx: HttpContext, next: NextFn, requiredScope?: ApiScope) {
    const authHeader = ctx.request.header('authorization') || ''
    if (!authHeader.startsWith('Bearer ')) {
      return ctx.response.status(401).json({
        error: 'API_KEY_REQUIRED',
        message: 'Authorization: Bearer <api_key> başlığı zorunludur.',
      })
    }

    const plainKey = authHeader.slice(7).trim()
    const keyModel = await apiKeyService.verifyApiKey(plainKey)
    if (!keyModel) {
      return ctx.response.status(401).json({
        error: 'INVALID_API_KEY',
        message: 'API anahtarı geçersiz, pasif veya süresi dolmuş.',
      })
    }

    if (requiredScope && !keyModel.hasPermission(requiredScope)) {
      return ctx.response.status(403).json({
        error: 'INSUFFICIENT_SCOPE',
        requiredScope,
        message: `Bu API anahtarı '${requiredScope}' yetkisine sahip değil.`,
      })
    }

    const allowed = rateLimiter.check(keyModel.keyPrefix, keyModel.rateLimitPerMinute)
    ctx.response.header('X-RateLimit-Limit', String(keyModel.rateLimitPerMinute))
    ctx.response.header(
      'X-RateLimit-Remaining',
      String(rateLimiter.remaining(keyModel.keyPrefix, keyModel.rateLimitPerMinute))
    )

    if (!allowed) {
      return ctx.response.status(429).json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Dakikalık API istek kotası aşıldı. Lütfen kısa süre sonra tekrar deneyin.',
      })
    }

    ctx.apiKey = {
      keyId: keyModel.id,
      keyPrefix: keyModel.keyPrefix,
      tenantId: keyModel.tenantId,
      userId: keyModel.userId,
      scopes: keyModel.scopes,
      rateLimitPerMinute: keyModel.rateLimitPerMinute,
    }

    if (keyModel.tenantId > 0) {
      const tenant = await Tenant.find(keyModel.tenantId)
      if (tenant) {
        ctx.tenant = tenant
      }
    }

    return next()
  }
}
