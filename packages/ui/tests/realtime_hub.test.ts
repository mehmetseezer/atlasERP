import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { createHub } from '../js/lib/realtime_hub.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { storePosition } from '../js/modules/scroll_memory.js'

interface Stream {
  closed: boolean
  csrf: () => string
  lost: () => void
  channels: Map<string, { emit: (data: unknown) => void; deleted: boolean }>
}

/** Transmit yerine geçen sahte akış. */
function fake() {
  const streams: Stream[] = []
  const open = (options: { csrf: () => string; onLost: () => void }) => {
    const stream: Stream = { closed: false, csrf: options.csrf, lost: options.onLost, channels: new Map() }
    streams.push(stream)
    return {
      close: () => (stream.closed = true),
      subscription: (channel: string) => {
        const handlers: Array<(data: unknown) => void> = []
        const entry = { emit: (data: unknown) => handlers.forEach((h) => h(data)), deleted: false }
        stream.channels.set(channel, entry)
        return {
          isCreated: true,
          create: () => undefined,
          delete: () => (entry.deleted = true),
          onMessage: (h: (data: unknown) => void) => handlers.push(h),
        }
      },
    }
  }
  return { streams, hub: createHub({ baseUrl: 'http://x', open }) }
}

const ask = (scope: string, ...channels: string[]) => ({ scope, csrf: `csrf-${scope}`, channels })

describe('canlı iletim merkezi', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('bütün sekmeler tek akışı paylaşır; ileti yalnızca kanalı isteyen sekmeye gider', () => {
    const { hub, streams } = fake()
    const [a, b] = [vi.fn(), vi.fn()]
    hub.receive('a', ask('u:1', 'bell', 'sales'), a)
    hub.receive('b', ask('u:1', 'bell'), b)
    expect(streams).toHaveLength(1)
    streams[0]!.channels.get('sales')!.emit({ n: 1 })
    streams[0]!.channels.get('bell')!.emit({ n: 2 })
    expect(a.mock.calls.map(([m]) => m)).toEqual([
      { channel: 'sales', data: { n: 1 } },
      { channel: 'bell', data: { n: 2 } },
    ])
    expect(b.mock.calls).toEqual([[{ channel: 'bell', data: { n: 2 } }]])
  })

  it('sayfa geçişinde hemen geri istenen kanalın aboneliği düşmez; istenmeyen kanal bırakılır', () => {
    const { hub, streams } = fake()
    hub.receive('a', ask('u:1', 'bell', 'sales'), vi.fn())
    hub.receive('a', ask('u:1', 'bell'), vi.fn())
    vi.advanceTimersByTime(1000)
    hub.receive('a', ask('u:1', 'bell', 'sales'), vi.fn())
    vi.advanceTimersByTime(60_000)
    expect(streams[0]!.channels.get('sales')!.deleted).toBe(false)
    hub.receive('a', ask('u:1', 'bell'), vi.fn())
    vi.advanceTimersByTime(60_000)
    expect(streams[0]!.channels.get('sales')!.deleted).toBe(true)
    expect(streams[0]!.closed).toBe(false)
    hub.receive('a', { bye: true }, vi.fn())
    vi.advanceTimersByTime(60_000)
    expect(streams[0]!.closed).toBe(true)
  })

  it('şirket ya da kullanıcı değişince akış yeniden açılır; eski kapsamdaki sekmeye ileti gitmez', () => {
    const { hub, streams } = fake()
    const old = vi.fn()
    hub.receive('a', ask('u:1', 'bell'), old)
    hub.receive('b', ask('u:2', 'bell'), vi.fn())
    expect(streams.map((s) => s.closed)).toEqual([true, false])
    expect(streams[1]!.csrf()).toBe('csrf-u:2')
    streams[1]!.channels.get('bell')!.emit({})
    expect(old).not.toHaveBeenCalled()
    // Kanal istemeyen giriş ekranı akışı kapatmaz.
    hub.receive('c', ask('guest'), vi.fn())
    expect(streams).toHaveLength(2)
    expect(streams[1]!.closed).toBe(false)
  })

  it('akış kesin kapanırsa artan aralıklarla yeniden açılır', () => {
    const { hub, streams } = fake()
    hub.receive('a', ask('u:1', 'bell'), vi.fn())
    streams[0]!.lost()
    hub.receive('a', ask('u:1', 'bell'), vi.fn())
    expect(streams).toHaveLength(1)
    vi.advanceTimersByTime(5000)
    expect(streams).toHaveLength(2)
    streams[1]!.lost()
    vi.advanceTimersByTime(5000)
    expect(streams).toHaveLength(2)
    vi.advanceTimersByTime(5000)
    expect(streams).toHaveLength(3)
  })
})

describe('kaydırma konumu', () => {
  it('adres başına son konum tutulur; en başta kalan sayfa silinir', () => {
    const entries = storePosition(storePosition([], '/a', 100), '/b', 50)
    expect(storePosition(entries, '/a', 300)).toEqual([['/a', 300], ['/b', 50]])
    expect(storePosition(entries, '/b', 0)).toEqual([['/a', 100]])
  })
})
