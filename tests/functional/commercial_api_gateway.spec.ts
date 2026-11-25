import { test } from '@japa/runner'
import http from 'node:http'
import server from '@adonisjs/core/services/server'
import db from '@adonisjs/lucid/services/db'
import { apiKeyService } from '../../app/core/api/api_key_service.ts'
import { webhookDispatcher } from '../../app/core/api/webhook_dispatcher.ts'
import { tenantManager } from '../../app/core/tenancy/tenant_manager.ts'
import { paginateQuery, parsePagination } from '../../app/core/utils/pagination.ts'
import Webhook from '../../addons/base/models/webhook.ts'
import Tenant from '../../addons/base/models/tenant.ts'

test.group('Commercial API Gateway, Webhooks & Core Pagination (System 4)', (group) => {
  let appServer: http.Server
  let baseUrl: string

  group.setup(async () => {
    appServer = http.createServer(server.handle.bind(server))
    await new Promise<void>((resolve) => {
      appServer.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = appServer.address()
    const port = typeof addr === 'object' && addr ? addr.port : 3333
    baseUrl = `http://127.0.0.1:${port}`
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) => {
      appServer.close((err) => (err ? reject(err) : resolve()))
    })
  })

  test('A1: API key generation returns plaintext once and stores only SHA-256 hash', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tenant = await tenantManager.createTenant({
      name: `API Tenant ${suffix}`,
      slug: `api-${suffix}`,
      plan: 'enterprise',
    })

    const { plainKey, prefix, model } = await apiKeyService.createApiKey({
      tenantId: tenant.id,
      name: 'Marketplace Sync Key',
      scopes: ['sales:read', 'invoicing:write'],
      rateLimitPerMinute: 30,
    })

    assert.isTrue(plainKey.startsWith('atlas_'))
    assert.equal(model.keyPrefix, prefix)
    assert.notEqual(model.keyHash, plainKey)
    assert.lengthOf(model.keyHash, 64)
    assert.isTrue(model.hasPermission('sales:read'))
    assert.isFalse(model.hasPermission('admin:write'))
  })

  test('A2: Valid Bearer API key authenticates /api/v1/me and resolves tenant context', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tenant = await tenantManager.createTenant({
      name: `Auth Tenant ${suffix}`,
      slug: `auth-${suffix}`,
      plan: 'pro',
    })

    const { plainKey } = await apiKeyService.createApiKey({
      tenantId: tenant.id,
      name: 'Live API Key',
      scopes: ['sales:read'],
      rateLimitPerMinute: 60,
    })

    const res = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { Authorization: `Bearer ${plainKey}` },
    })

    assert.equal(res.status, 200)
    const json = (await res.json()) as { tenant: { slug: string; plan: string } }
    assert.equal(json.tenant.slug, tenant.slug)
    assert.equal(json.tenant.plan, 'pro')
  })

  test('A3: Missing or invalid API key returns 401 Unauthorized', async ({ assert }) => {
    const missingRes = await fetch(`${baseUrl}/api/v1/me`)
    assert.equal(missingRes.status, 401)

    const badRes = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { Authorization: 'Bearer atlas_invalid_key_0000' },
    })
    assert.equal(badRes.status, 401)
  })

  test('A4: Rate limiter blocks requests exceeding per-minute quota with 429', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tenant = await tenantManager.createTenant({
      name: `Rate Tenant ${suffix}`,
      slug: `rate-${suffix}`,
      plan: 'starter',
    })

    const { plainKey } = await apiKeyService.createApiKey({
      tenantId: tenant.id,
      name: 'Tight Limit Key',
      scopes: ['sales:read'],
      rateLimitPerMinute: 2,
    })

    const r1 = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { Authorization: `Bearer ${plainKey}` },
    })
    const r2 = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { Authorization: `Bearer ${plainKey}` },
    })
    const r3 = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { Authorization: `Bearer ${plainKey}` },
    })

    assert.equal(r1.status, 200)
    assert.equal(r2.status, 200)
    assert.equal(r3.status, 429)
  })

  test('A5: WebhookDispatcher sends signed POST with valid HMAC-SHA256 header and logs delivery', async ({
    assert,
  }) => {
    let receivedBody = ''
    let receivedSig = ''
    let receivedEvent = ''

    const receiver = http.createServer((req, res) => {
      receivedSig = String(req.headers['x-atlas-signature'] || '')
      receivedEvent = String(req.headers['x-atlas-event'] || '')
      req.on('data', (chunk) => {
        receivedBody += chunk.toString()
      })
      req.on('end', () => {
        res.statusCode = 200
        res.end('ok')
      })
    })

    await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', () => resolve()))
    const port = (receiver.address() as { port: number }).port

    try {
      await Webhook.query().where('tenant_id', 99999).delete()
      const secret = 'whsec_test_secret_123'
      const wh = await Webhook.create({
        tenantId: 99999,
        name: 'Invoice Hook',
        url: `http://127.0.0.1:${port}/hook`,
        events: ['invoice.created'],
        secret,
        isActive: true,
        failureCount: 0,
      })

      const results = await webhookDispatcher.dispatch(
        'invoice.created',
        { invoiceId: 123, total: 500 },
        99999
      )

      assert.lengthOf(results, 1)
      assert.isTrue(results[0].success)
      assert.equal(results[0].statusCode, 200)
      assert.equal(receivedEvent, 'invoice.created')
      assert.isTrue(webhookDispatcher.verifySignature(receivedBody, secret, receivedSig))

      const deliveryRow = await db.from('webhook_deliveries').where('webhook_id', wh.id).first()
      assert.isNotNull(deliveryRow)
      assert.equal(deliveryRow.status_code, 200)
    } finally {
      await Webhook.query().where('tenant_id', 99999).delete()
      await new Promise<void>((resolve) => receiver.close(() => resolve()))
    }
  })

  test('A6: Failed webhook delivery increments failureCount and records error', async ({
    assert,
  }) => {
    await Webhook.query().where('tenant_id', 88888).delete()
    const wh = await Webhook.create({
      tenantId: 88888,
      name: 'Broken Hook',
      url: 'http://127.0.0.1:1/unreachable',
      events: ['payment.received'],
      secret: 'whsec_fail',
      isActive: true,
      failureCount: 0,
    })

    try {
      const results = await webhookDispatcher.dispatch('payment.received', { amount: 100 }, 88888)
      assert.lengthOf(results, 1)
      assert.isFalse(results[0].success)

      await wh.refresh()
      assert.equal(wh.failureCount, 1)
    } finally {
      await Webhook.query().where('tenant_id', 88888).delete()
    }
  })

  test('P1: Core pagination utility clamps limits and returns standardized PaginatedResult', async ({
    assert,
  }) => {
    const clamped = parsePagination({ page: -3, perPage: 9999 })
    assert.equal(clamped.page, 1)
    assert.equal(clamped.perPage, 100)

    const result = await paginateQuery(Tenant.query().orderBy('id', 'desc'), {
      page: 1,
      perPage: 2,
    })
    assert.isArray(result.data)
    assert.isAtMost(result.data.length, 2)
    assert.equal(result.meta.perPage, 2)
    assert.equal(result.meta.currentPage, 1)
    assert.isAtLeast(result.meta.lastPage, 1)
  })
})
