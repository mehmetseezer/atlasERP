/**
 * Canlı iletim (PDF 14.5): Transmit (SSE) + RealtimeRelay.
 *
 * Güvenlik (PDF 8.4, 14.4 kritik kural):
 * - Üç Transmit ucu da oturum ister (401); oturum ve şirket bağlamı normal middleware zincirinden
 *   (session → request_context) gelir.
 * - Abonelik deny-by-default: yalnızca aşağıdaki kanal kalıpları kabul edilir; Transmit'in kayıtsız
 *   kanalı serbest bırakan varsayılanına güvenilmez.
 * - Akış kimliği (uid) onu açan kullanıcı ve şirkete bağlanır; başkasının uid'i ile abone olunamaz.
 */
import { __, translateStored } from '@atlas/kernel'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { Router } from '@adonisjs/core/http'
import type { ApplicationService } from '@adonisjs/core/types'
import { RuntimeTokens } from '@atlas/core-runtime'
import { DataTokens } from '@atlas/core-data'
import { RealtimeRelay, ServicesTokens, type RealtimeNotification, type RealtimePayload } from '@atlas/core-services'
import type { Application } from '../start/kernel.ts'
import type { AtlasRequestState } from './middleware/request_context_middleware.ts'

type Transmit = {
  registerRoutes(modifier?: (route: ReturnType<Router['get']>) => void): void
  authorize<T extends Record<string, string>>(
    channel: string,
    cb: (ctx: HttpContext, params: T) => boolean | Promise<boolean>
  ): void
  broadcast(channel: string, payload: RealtimePayload): void
  on(event: 'disconnect', cb: (e: { uid: string }) => void): void
}

const SEGMENT = '[A-Za-z0-9_-]{1,64}'
const NOTIFICATIONS = new RegExp(`^company/(${SEGMENT})/users/(${SEGMENT})/notifications$`)
const MODULE = new RegExp(`^company/(${SEGMENT})/([a-z][a-z0-9_-]{0,63})$`)
const UID = /^[A-Za-z0-9-]{8,64}$/

const actorOf = (state: AtlasRequestState | undefined) => {
  const p = state?.principal
  return p ? (p.userId ?? p.id) : undefined
}

/** Kanal erişim kuralı (sunucu tarafı tek kaynak). */
export function canAccessChannel(
  state: AtlasRequestState | undefined,
  channel: string,
  installed: (module: string) => boolean
): boolean {
  const actor = actorOf(state)
  if (!actor || !state?.companyId) return false
  const n = NOTIFICATIONS.exec(channel)
  if (n) return n[1] === state.companyId && n[2] === actor
  const m = MODULE.exec(channel)
  if (m) return m[1] === state.companyId && m[2] !== 'users' && installed(m[2]!)
  return false
}

/** uid → sahibi (kullanıcı + şirket). Bellek içi; akış kapanınca silinir. */
const owners = new Map<string, string>()
const ownerKey = (state: AtlasRequestState | undefined) => `${actorOf(state) ?? ''}|${state?.companyId ?? ''}`

export function registerRealtimeRoutes(transmit: Transmit, atlas: Application): void {
  const installed = (module: string) => atlas.modules().isAvailable(module)
  transmit.authorize<{ companyId: string; userId: string }>(
    'company/:companyId/users/:userId/notifications',
    (ctx, p) => canAccessChannel(ctx.atlas, `company/${p.companyId}/users/${p.userId}/notifications`, installed)
  )
  transmit.authorize<{ companyId: string; module: string }>('company/:companyId/:module', (ctx, p) =>
    canAccessChannel(ctx.atlas, `company/${p.companyId}/${p.module}`, installed)
  )
  transmit.on('disconnect', ({ uid }) => owners.delete(uid))

  const guard = async (ctx: HttpContext, next: NextFn) => {
    if (!ctx.atlas?.principal || !ctx.atlas.companyId) return ctx.response.unauthorized({ error: __('Oturum gerekli.') })
    const uid = String(ctx.request.input('uid') ?? '')
    if (!UID.test(uid)) return ctx.response.badRequest({ error: __('Geçersiz akış kimliği.') })
    const key = ownerKey(ctx.atlas)
    if (ctx.request.url() === '/__transmit/events') {
      const owner = owners.get(uid)
      if (owner && owner !== key) return ctx.response.forbidden({ error: __('Akış kimliği başka oturuma ait.') })
      owners.set(uid, key)
      return next()
    }
    if (owners.get(uid) !== key) return ctx.response.forbidden({ error: __('Akış bu oturuma ait değil.') })
    const channel = String(ctx.request.input('channel') ?? '')
    if (!canAccessChannel(ctx.atlas, channel, installed))
      return ctx.response.forbidden({ error: __('Kanala erişim yetkiniz yok.') })
    return next()
  }
  transmit.registerRoutes((route) => {
    route.use(guard)
  })
}

/** Bildirimi tarayıcı yüküne çevirir: zil sayacı, akış satırı ve toast için alanlar. */
function formatNotification(n: RealtimeNotification): RealtimePayload {
  return {
    type: 'notification',
    id: n.id,
    kind: n.kind,
    title: translateStored(n.title),
    body: n.body && translateStored(n.body),
    link: n.link,
    createdAt: n.createdAt,
  }
}

/** HTTP sürecinde relay'i kurar ve başlatır (provider start). */
export async function startRealtime(app: ApplicationService, atlas: Application): Promise<RealtimeRelay | undefined> {
  if (!atlas.config.realtimeEnabled) return undefined
  const transmit = (await app.container.make('transmit')) as unknown as Transmit
  const tx = atlas.container.resolve(DataTokens.Transactions)
  const runtime = atlas.container.resolve(RuntimeTokens.Modules)
  const relay = new RealtimeRelay({
    tx,
    broadcaster: transmit,
    logger: atlas.logger,
    now: () => atlas.context.now(),
    pollIntervalMs: atlas.config.realtimePollMs,
    // Bildirim, alıcının diline çevrilerek gönderilir.
    formatNotification: async (n) => {
      const locales = atlas.container.resolve(ServicesTokens.Locales)
      return locales.run(await locales.localeOf(n.userId), () => formatNotification(n))
    },
    realtimeEvents: () => {
      const names = new Set<string>()
      for (const s of runtime.status()) {
        if (!runtime.isAvailable(s.id)) continue
        for (const e of runtime.registry.get(s.id)?.manifest?.events.publishes ?? []) if (e.realtime) names.add(e.name)
      }
      return names
    },
  })
  atlas.container.resolve(ServicesTokens.Notifications).onDelivered(() => relay.wake())
  tx.onOutboxCommitted(() => relay.wake())
  atlas.container.register(ServicesTokens.Realtime, { useValue: relay })
  relay.start()
  return relay
}
