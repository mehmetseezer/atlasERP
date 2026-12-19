/**
 * Bildirim kutusu ve canlı iletim (Modül Kitapçığı 02 · Bildirimler, Mimari Kitapçık 14.5):
 * zil sayacı, liste, okundu işaretleme, tercihler; Transmit uçlarının oturum, kanal ve akış
 * sahipliği denetimleri; commit edilen bildirimin SSE akışına düşmesi.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEV_USER_ID } from '../http/dev_login.ts'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const CO = 'co-A'
const OTHER = 'co-B'

describe('Bildirimler ve canlı iletim', () => {
  let harness: HttpHarness

  beforeAll(async () => {
    harness = await startHttpApp({
      memberships: { [DEV_USER_ID]: [CO], 'u-ayse': [CO] },
      env: { ATLAS_REALTIME_POLL_MS: '100' },
    })
    await harness.setIdentity(DEV_USER_ID, [])
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const signedIn = async () => {
    const c = harness.client()
    await c.devLogin()
    await c.get('/')
    return c
  }

  const realtimeMeta = (html: string) => {
    const raw = /name="atlas-realtime" content="([^"]*)"/.exec(html)?.[1] ?? ''
    return raw
      ? (JSON.parse(
          raw
            .replace(/&quot;/g, '"')
            .replace(/&#x2F;/g, '/')
            .replace(/&amp;/g, '&')
        ) as Record<string, unknown>)
      : null
  }

  it('oturumsuz sayfada kanal yok; Transmit uçları 401 verir', async () => {
    const c = harness.client()
    const home = await c.get('/')
    expect(realtimeMeta(home.text)).toBeNull()
    expect((await c.get(`/__transmit/events?uid=${randomUUID()}`)).status).toBe(401)
    expect(
      (
        await c.post('/__transmit/subscribe', {
          uid: randomUUID(),
          channel: `company/${CO}/users/${DEV_USER_ID}/notifications`,
        })
      ).status
    ).toBe(401)
    expect((await c.get('/notifications/flyout')).status).toBe(401)
  })

  it('zil sayacı, liste, açma ve tümünü okundu sayma', async () => {
    const c = await signedIn()
    await harness.notify(
      [DEV_USER_ID],
      { kind: 'sales.order-confirmed', title: 'SO-1 onaylandı', body: 'Acme', link: '/sales/orders' },
      CO,
      'u-ayse'
    )
    await harness.notify([DEV_USER_ID], { kind: 'base.approval-requested', title: 'Onay bekliyor' }, CO, 'u-ayse')
    // başka şirketteki bildirim bu şirkette görünmez
    await harness.notify([DEV_USER_ID], { kind: 'sales.order-confirmed', title: 'Başka şirket' }, OTHER, 'u-ayse')

    const home = await c.get('/')
    const meta = realtimeMeta(home.text)
    expect(meta).toMatchObject({
      unread: 2,
      flyout: '/notifications/flyout',
      notifications: `company/${CO}/users/${DEV_USER_ID}/notifications`,
    })
    expect(home.text).toContain('data-testid="notifications-bell"')

    const flyout = await c.get('/notifications/flyout')
    expect(flyout.status).toBe(200)
    expect(flyout.text).toContain('<turbo-frame id="ax-notifications">')
    expect(flyout.text).toContain('SO-1 onaylandı')
    expect(flyout.text).not.toContain('Başka şirket')
    const ids = [...flyout.text.matchAll(/href="\/notifications\/([A-Z0-9]+)\/open"/g)].map((m) => m[1]!)
    expect(ids).toHaveLength(2)

    // bağlantısız bildirim ana sayfaya düşer; kendi bildirimi okundu olur
    const unsafe = await c.get(`/notifications/${ids[0]}/open`)
    expect(unsafe.status).toBe(303)
    expect(unsafe.headers.get('location')).toBe('/')
    const safe = await c.get(`/notifications/${ids[1]}/open`)
    expect(safe.headers.get('location')).toBe('/sales/orders')
    expect((await c.get('/notifications/NOPE/open')).status).toBe(404)

    await harness.notify([DEV_USER_ID], { kind: 'sales.order-confirmed', title: 'SO-2 onaylandı' }, CO, 'u-ayse')
    expect(realtimeMeta((await c.get('/')).text)).toMatchObject({ unread: 1 })
    const readAll = await c.post('/notifications/read-all')
    expect(readAll.status).toBe(303)
    expect(realtimeMeta((await c.get('/')).text)).toMatchObject({ unread: 0 })
  })

  it('tercihler kaydedilir; kapatılan tür kutuya düşmez', async () => {
    const c = await signedIn()
    const page = await c.get('/account/notifications')
    expect(page.status).toBe(200)
    expect(page.text).toContain('sales.order-confirmed')
    expect(page.text).toContain('E-posta kanalı bu kurulumda kapalı')
    const saved = await c.request('POST', '/account/notifications', {
      body: new URLSearchParams([
        ['_csrf', c.csrfToken],
        ['kinds[]', 'sales.order-confirmed'],
        ['kinds[]', 'base.approval-requested'],
        ['in_app[]', 'base.approval-requested'],
      ]).toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    expect(saved.status).toBe(303)
    expect(await harness.notify([DEV_USER_ID], { kind: 'sales.order-confirmed', title: 'Gizli' }, CO, 'u-ayse')).toBe(0)
    expect(
      await harness.notify([DEV_USER_ID], { kind: 'base.approval-requested', title: 'Görünür' }, CO, 'u-ayse')
    ).toBe(1)
  })

  describe('Transmit', () => {
    const subscribe = (c: CookieClient, uid: string, channel: string) =>
      c.request('POST', '/__transmit/subscribe', {
        body: JSON.stringify({ uid, channel }),
        headers: { 'content-type': 'application/json', 'x-csrf-token': c.csrfToken },
      })

    /** SSE akışını açar; gelen veriyi biriktirir. */
    const open = async (c: CookieClient, uid: string) => {
      const controller = new AbortController()
      const response = await fetch(`${harness.baseUrl}/__transmit/events?uid=${uid}`, {
        headers: { cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; '), accept: 'text/event-stream' },
        signal: controller.signal,
      })
      let buffer = ''
      const reader = response.body!.getReader()
      const pump = (async () => {
        const decoder = new TextDecoder()
        try {
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value)
          }
        } catch {
          /* kapatıldı */
        }
      })()
      return {
        status: response.status,
        text: () => buffer,
        close: async () => {
          controller.abort()
          await pump
        },
      }
    }

    const waitFor = async (check: () => boolean, ms = 5000) => {
      const until = Date.now() + ms
      while (!check()) {
        if (Date.now() > until) throw new Error('zaman aşımı')
        await new Promise((r) => setTimeout(r, 50))
      }
    }

    it('kendi kanalına abone olunur ve commit edilen bildirim akışa düşer', async () => {
      const c = await signedIn()
      const uid = randomUUID()
      const stream = await open(c, uid)
      expect(stream.status).toBe(200)
      try {
        const own = `company/${CO}/users/${DEV_USER_ID}/notifications`
        expect((await subscribe(c, uid, own)).status).toBe(204)
        await harness.notify([DEV_USER_ID], { kind: 'base.approval-requested', title: 'Canlı bildirim' }, CO, 'u-ayse')
        await waitFor(() => stream.text().includes('Canlı bildirim'))
        expect(stream.text()).toContain(own)
      } finally {
        await stream.close()
      }
    })

    it('deny-by-default: başkasının kanalı, başka şirket, bilinmeyen kanal ve CSRF reddedilir', async () => {
      const c = await signedIn()
      const uid = randomUUID()
      const stream = await open(c, uid)
      try {
        expect((await subscribe(c, uid, `company/${CO}/users/u-ayse/notifications`)).status).toBe(403)
        expect((await subscribe(c, uid, `company/${OTHER}/users/${DEV_USER_ID}/notifications`)).status).toBe(403)
        expect((await subscribe(c, uid, 'herkes')).status).toBe(403)
        expect((await subscribe(c, uid, `company/${CO}/sales`)).status).toBe(403) // modül kurulu değil
        const noCsrf = await c.request('POST', '/__transmit/subscribe', {
          body: JSON.stringify({ uid, channel: `company/${CO}/users/${DEV_USER_ID}/notifications` }),
          headers: { 'content-type': 'application/json' },
        })
        expect(noCsrf.status).toBe(419)
      } finally {
        await stream.close()
      }
    })

    it('akışı açılmamış ya da geçersiz kimlikle abone olunamaz', async () => {
      const c = await signedIn()
      const own = `company/${CO}/users/${DEV_USER_ID}/notifications`
      expect((await subscribe(c, randomUUID(), own)).status).toBe(403)
      expect((await subscribe(c, 'kisa', own)).status).toBe(400)
    })
  })
})
