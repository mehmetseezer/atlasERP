import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { checkDefinition, makeProgram, PROGRAM_TEMPLATES, readProgram } from '@atlas/cli'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { parseFlow, pluralOf, programEntities, registerProgramBuilder } from '../js/components/program_builder.js'

/** Alpine bileşen verisini derin Proxy ile sarar; testler de aynı biçimde çalışır (structuredClone Proxy'de hata verir). */
function reactive<T extends object>(target: T, seen = new WeakMap<object, object>()): T {
  if (seen.has(target)) return seen.get(target) as T
  const proxy = new Proxy(target, {
    get(o, k, receiver) {
      const v = Reflect.get(o, k, receiver)
      return v !== null && typeof v === 'object' ? reactive(v, seen) : v
    },
  })
  seen.set(target, proxy)
  return proxy
}

function wizard(state: object): any {
  let factory: (() => any) | undefined
  registerProgramBuilder({ data: (_name: string, f: () => any) => (factory = f) })
  const w = reactive(factory!())
  w.$root = { dataset: { state: JSON.stringify(state) } }
  w.init()
  return w
}
const templateState = (id: string) => {
  const t = PROGRAM_TEMPLATES.find((x) => x.id === id)!
  return { template: { ...t, id, from: id } }
}

describe('program sihirbazı', () => {
  beforeAll(() => void vi.stubGlobal('document', { querySelector: () => null }))
  afterAll(() => void vi.unstubAllGlobals())

  it('çoğul ad son ünlüye göre kurulur', () => {
    expect(['Müşteri', 'Kart', 'Ürün', 'Araç', ''].map(pluralOf)).toEqual(['Müşteriler', 'Kartlar', 'Ürünler', 'Araçlar', ''])
  })

  it('aşama metni durum ve düğmelere çevrilir', () => {
    const flow = parseFlow('Açık > Yapılıyor > Bitti | İptal')
    expect(flow.states.map((s: { id: string }) => s.id)).toEqual(['acik', 'yapiliyor', 'bitti', 'iptal'])
    expect(flow.transitions.at(-1)).toMatchObject({ to: 'iptal', from: ['acik', 'yapiliyor'] })
    expect(parseFlow('Açık')).toBeUndefined()
  })

  it('yazıyla anlatılan tablolar geçerli tanım olur ve birbirine bağlanır', () => {
    const w = wizard({ iconShape: 'ring', iconColor: 'blue' })
    w.head.label = 'Halı yıkama'
    w.nameChanged()
    Object.assign(w.tables[0], { label: 'Müşteri', fields: 'Ad *\nTelefon' })
    w.tableNamed(w.tables[0])
    w.addTable()
    Object.assign(w.tables[1], { label: 'Sipariş', fields: 'Konu *\nMüşteri *\nAlış tarihi\nTür: Halı, Koltuk\nSorumlu: kullanıcı', flow: 'Alındı > Bitti' })
    w.tableNamed(w.tables[1])
    const { module, entities } = readProgram(JSON.parse(JSON.stringify(w.payload())))
    expect(module.id).toBe('haliyikama')
    for (const e of entities) checkDefinition(e)
    expect(entities[0]).toMatchObject({ name: 'musteri', plural: 'musteriler', panelSlot: true })
    expect(entities[1]).toMatchObject({
      fields: [{ name: 'konu' }, { name: 'musteriId', type: 'relation', target: 'musteri', required: true }, { type: 'date' }, { type: 'select' }, { target: 'base.user' }],
      panels: [{ slot: 'haliyikama.musteri-panel', input: 'musteriId', field: 'musteriId' }],
      calendar: { date: 'alisTarihi' },
    })
  })

  it('başka kodla açılan hazır program ve eklenen alan üretilir', () => {
    const w = wizard(templateState('odunc'))
    w.head.id = 'kitaplik'
    w.ready[2].extra = 'Teslim eden: kullanıcı\nHasar notu'
    const root = mkdtempSync(join(tmpdir(), 'atlas-wizard-'))
    try {
      mkdirSync(join(root, 'addons'))
      symlinkSync(resolve(import.meta.dirname, '../../../addons/base'), join(root, 'addons/base'), 'junction')
      const files = makeProgram({ root, program: readProgram(JSON.parse(JSON.stringify(w.payload()))) }).preview()
      const saved = files.find((f) => f.path.endsWith('builder/odunc.json'))!.after
      expect(saved).toContain('"kitaplik.esya-panel"')
      expect(saved).toContain('"hasarNotu"')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.each(PROGRAM_TEMPLATES.map((t) => t.id))('hazır program %s değiştirilmeden kaydedilebilir', (id) => {
    const w = wizard(templateState(id))
    const { entities } = readProgram(JSON.parse(w.form({}).get('payload')))
    expect(entities).toHaveLength(w.ready.length)
  })

  it('istek gönderilmeden çıkan hata sunucu hatası gibi gösterilmez', async () => {
    const w = wizard(templateState('servis'))
    Object.assign(w, { $refs: {}, $nextTick: () => {} })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    try {
      await w.preview()
      expect(w.error).toBe('Sunucuya ulaşılamadı.')
      w.payload = () => {
        throw new Error('bozuk')
      }
      await w.preview()
      expect(w.error).toBe('Tanım hazırlanamadı: bozuk')
      expect(fetched).toHaveBeenCalledTimes(1)
    } finally {
      log.mockRestore()
      fetched.mockRestore()
    }
  })

  it('başkasının bağlandığı tablo çıkarılamaz; seçilen tablonun bağlandıkları da gelir', () => {
    const w = wizard(templateState('egitim'))
    const [kurs, , kayit, taksit] = w.ready
    expect(w.neededBy(kurs)).toEqual(['Kurs kayıtları'])
    for (const r of w.ready) r.on = false
    taksit.on = true
    w.readyToggled(taksit)
    expect([kurs.on, kayit.on]).toEqual([true, true])
    expect(programEntities({ module: 'egitim', from: 'egitim', ready: w.ready, tables: [] })).toHaveLength(4)
  })
})
