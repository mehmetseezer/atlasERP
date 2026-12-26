import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { withSaving } from '../js/components/module_builder_save.js'

const FILES = [{ action: 'create', path: 'addons/x/module.json', conflicts: 0, lines: [] }]

/** Yanıtı testin verdiği sunucu */
function server() {
  const calls: Array<{ url: string; form: URLSearchParams; answer: (body: object, ok?: boolean) => Promise<void> }> = []
  vi.stubGlobal('fetch', (url: string, init: { body: URLSearchParams }) =>
    new Promise((resolve) =>
      calls.push({
        url,
        form: init.body,
        answer: async (body, ok = true) => {
          resolve({ ok, status: ok ? 200 : 422, json: async () => body })
          await vi.advanceTimersByTimeAsync(0)
        },
      })
    )
  )
  return calls
}

function screen(): any {
  const root = { isConnected: true }
  return Object.assign(withSaving({ kind: 'module', module: '', mode: 'create', name: 'A', payload() { return { name: this.name } } }), {
    $root: root,
    $refs: {},
    $nextTick: (f: () => void) => f(),
  })
}

describe('builder kaydetme adımı', () => {
  const assign = vi.fn()
  const toast = { success: vi.fn(), error: vi.fn() }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    vi.stubGlobal('document', { querySelector: () => null })
    vi.stubGlobal('window', { location: { assign }, addEventListener: () => {}, Atlas: { toast } })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('bildirim yalnızca uzayan işte görünür, iş bitince kalkar', async () => {
    const calls = server()
    const s = screen()
    void s.preview()
    expect([s.busy, s.working]).toEqual([true, ''])
    await vi.advanceTimersByTimeAsync(500)
    expect([s.working, s.workingSlow]).toEqual(['Değişecek dosyalar hazırlanıyor…', false])
    await vi.advanceTimersByTimeAsync(3000)
    expect(s.workingSlow).toBe(true)
    void s.preview()
    expect(calls).toHaveLength(1)
    await calls[0]!.answer({ digest: 'd', files: FILES })
    expect([s.busy, s.working, s.previewOpen]).toEqual([false, '', true])
  })

  it('hazırlanırken değişen tanım yeniden hazırlanır; önizlenen tanım yazılır', async () => {
    const calls = server()
    const s = screen()
    void s.preview()
    s.name = 'B'
    await calls[0]!.answer({ digest: 'eski', files: [] })
    expect(s.previewOpen).toBe(false)
    expect(calls[1]!.form.get('payload')).toBe('{"name":"B"}')
    await calls[1]!.answer({ digest: 'yeni', files: FILES })
    expect(s.previewOpen).toBe(true)

    void s.apply()
    expect(calls[2]!.url).toBe('/_dev/builder/apply')
    expect(Object.fromEntries(calls[2]!.form)).toMatchObject({ payload: '{"name":"B"}', digest: 'yeni' })
    await calls[2]!.answer({ redirect: '/m' })
    expect(assign).toHaveBeenCalledWith('/m')
    expect(s.busy).toBe(true)
  })

  it('hata gösterilir ve düğmeler yeniden açılır', async () => {
    const calls = server()
    const s = screen()
    void s.preview()
    await calls[0]!.answer({ error: { message: 'ad gerekli' } }, false)
    expect([s.error, s.busy, s.previewOpen]).toEqual(['ad gerekli', false, false])
  })

  it('başka sayfaya geçen kullanıcı geri çekilmez, sonuç bildirilir', async () => {
    const calls = server()
    const s = screen()
    void s.preview()
    await calls[0]!.answer({ digest: 'd', files: FILES })
    void s.apply()
    s.$root.isConnected = false
    await calls[1]!.answer({ redirect: '/m' })
    expect(assign).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalled()
  })
})
