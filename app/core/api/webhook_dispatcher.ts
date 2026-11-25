import crypto from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Webhook from '../../../addons/base/models/webhook.ts'
import type { WebhookDeliveryResult, WebhookEvent } from './types.ts'

const MAX_CONSECUTIVE_FAILURES = 5

export class WebhookDispatcher {
  /**
   * Compute HMAC-SHA256 hex signature for a webhook payload body.
   */
  signPayload(body: string, secret: string): string {
    return crypto.createHmac('sha256', secret).update(body).digest('hex')
  }

  /**
   * Verify an incoming HMAC-SHA256 webhook signature using timing-safe comparison.
   */
  verifySignature(body: string, secret: string, signature: string): boolean {
    const expected = this.signPayload(body, secret)
    if (signature.length !== expected.length) return false
    return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))
  }

  /**
   * Dispatch a signed HTTP POST event to all active webhooks subscribed to the event.
   */
  async dispatch(
    event: WebhookEvent,
    payload: Record<string, unknown>,
    tenantId?: number
  ): Promise<WebhookDeliveryResult[]> {
    const query = Webhook.query().where('is_active', true)
    if (tenantId !== undefined) {
      query.where('tenant_id', tenantId)
    }

    const candidates = await query
    const matching = candidates.filter((wh) => wh.hasEvent(event))
    const results: WebhookDeliveryResult[] = []

    const serializedBody = JSON.stringify({
      event,
      timestamp: new Date().toISOString(),
      data: payload,
    })

    for (const webhook of matching) {
      const startedAt = Date.now()
      const signature = this.signPayload(serializedBody, webhook.secret)

      let statusCode: number | null = null
      let responseBody: string | null = null
      let success = false
      let errorMessage: string | undefined

      try {
        const res = await fetch(webhook.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Atlas-Event': event,
            'X-Atlas-Signature': signature,
          },
          body: serializedBody,
        })

        statusCode = res.status
        const rawBody = await res.text()
        responseBody = rawBody.slice(0, 2000)
        success = res.ok
        if (!res.ok) {
          errorMessage = `HTTP ${res.status}`
        }
      } catch (err: unknown) {
        errorMessage = err instanceof Error ? err.message : String(err)
      }

      const durationMs = Date.now() - startedAt

      await db.table('webhook_deliveries').insert({
        webhook_id: webhook.id,
        event,
        payload: serializedBody,
        status_code: statusCode,
        response_body: responseBody,
        success,
        attempt: 1,
        duration_ms: durationMs,
        error_message: errorMessage ?? null,
        delivered_at: DateTime.now().toSQL(),
      })

      webhook.lastTriggeredAt = DateTime.now()
      if (success) {
        webhook.failureCount = 0
      } else {
        webhook.failureCount = (webhook.failureCount || 0) + 1
        if (webhook.failureCount >= MAX_CONSECUTIVE_FAILURES) {
          webhook.isActive = false
        }
      }
      await webhook.save()

      results.push({
        webhookId: webhook.id,
        success,
        statusCode,
        durationMs,
        errorMessage,
      })
    }

    return results
  }
}

export const webhookDispatcher = new WebhookDispatcher()
export default webhookDispatcher
