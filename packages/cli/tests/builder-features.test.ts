/** Module builder · görünüm ve otomasyon: olay, bildirim, hatırlatma, pano, takvim, kendi kayıtları, ölçü, zorunlu alan. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { makeEntityFrom, moduleNew, readDefinition, run, updateEntityFrom, type EntityDefinition } from '../src/index.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const VAR = join(ROOT, 'var')
const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const STAGE: EntityDefinition = {
  version: 1,
  name: 'stage',
  label: 'Aşama',
  pluralLabel: 'Aşamalar',
  fields: [
    { name: 'name', type: 'text', required: true, label: 'Ad' },
    { name: 'sequence', type: 'int', required: true, label: 'Sıra' },
    { name: 'chance', type: 'int', required: true, label: 'Olasılık' },
    { name: 'needsRevenue', type: 'bool', label: 'Tutar zorunlu' },
  ],
}
const DEAL: EntityDefinition = {
  version: 1,
  name: 'deal',
  label: 'Fırsat',
  pluralLabel: 'Fırsatlar',
  fields: [
    { name: 'name', type: 'text', required: true, label: 'Ad' },
    { name: 'stageId', type: 'relation', required: true, label: 'Aşama', target: 'stage' },
    { name: 'ownerId', type: 'relation', label: 'Sahip', target: 'base.user' },
    { name: 'revenue', type: 'money', label: 'Tutar' },
    { name: 'chance', type: 'int', label: 'Olasılık' },
    { name: 'dueOn', type: 'date', label: 'Kapanış' },
  ],
  states: [{ id: 'open', label: 'Açık' }, { id: 'won', label: 'Kazanıldı' }],
  transitions: [{ id: 'win', label: 'Kazan', from: ['open'], to: 'won' }],
}

function workspace(definition: Partial<EntityDefinition> = {}) {
  mkdirSync(VAR, { recursive: true })
  const root = mkdtempSync(join(VAR, 'cli-features-'))
  dirs.push(root)
  cpSync(join(ROOT, 'addons/base'), join(root, 'addons/base'), { recursive: true, filter: (src) => !src.includes('node_modules') })
  moduleNew({ root, id: 'servis', name: 'Servis' }).apply()
  makeEntityFrom({ root, module: 'servis', definition: STAGE }).apply()
  const make = (next: Partial<EntityDefinition>) => makeEntityFrom({ root, module: 'servis', definition: { ...DEAL, ...next } })
  make(definition).apply()
  const read = (path: string) => readFileSync(join(root, 'addons/servis', path), 'utf8')
  const saved = () => readDefinition(read('builder/deal.json'))
  const update = (next: Partial<EntityDefinition>) => updateEntityFrom({ root, module: 'servis', definition: { ...saved(), ...next } })
  return { root, read, saved, update }
}

describe('görünüm ve otomasyon', () => {
  it('sonradan eklenen bölümler dosyaları, izinleri, menüyü ve manifesti günceller', () => {
    const w = workspace()
    w.update({
      publishes: [{ event: 'deal-won', on: 'win', fields: ['revenue'] }, { event: 'deal-moved', on: 'change:stageId' }],
      notifies: [{ id: 'assigned', on: 'change:ownerId', to: ['ownerId'], title: 'Sahip değişti' }],
      reminders: [{ id: 'due', date: 'dueOn', to: ['ownerId'], title: 'Kapanış yarın', days: 1, states: ['open'] }],
      ownership: { field: 'ownerId' },
      board: { by: 'stageId', order: 'sequence', amount: 'weighted' },
      requiredBy: { field: 'stageId', rules: { needsRevenue: 'revenue' } },
      measures: [{ name: 'weighted', label: 'Ağırlıklı', left: 'revenue', right: 'chance', percent: true }],
      calendar: { date: 'dueOn' },
    }).apply()
    const manifest = JSON.parse(w.read('module.json')) as { capabilities: string[]; permissions: string[]; events: { publishes: unknown[] } }
    expect(manifest.capabilities).toEqual(expect.arrayContaining(['events', 'jobs']))
    expect(manifest.permissions).toContain('servis.deal.read-all')
    expect(manifest.events.publishes).toEqual([{ name: 'servis.deal-won.v1', realtime: false }, { name: 'servis.deal-moved.v1', realtime: false }])
    const routes = w.read('presentation/http/routes.ts')
    expect(routes.indexOf('/deals/board')).toBeLessThan(routes.indexOf("'/deals/:id'"))
    expect(w.read('registration/navigation.ts')).toContain('deals.calendar')
    expect(w.read('contracts/deal.ts')).toContain('readonly weighted: string | null')
    // Aynı tanım ikinci kez hiçbir dosyayı değiştirmez.
    expect(w.update({}).preview()).toEqual([])
  })

  it('durum panosu düğmeyi çalıştırır; ayrı taşıma komutu üretilmez', () => {
    const w = workspace({ board: { by: 'status' } })
    expect(w.read('presentation/http/controllers/deal-board.controller.ts')).toContain('TRANSITIONS[step.id]')
    expect(w.read('contracts/deal.ts')).not.toContain('MoveDeal')
  })

  it.each<[string, Partial<EntityDefinition>, RegExp]>([
    ['bilinmeyen düğme', { publishes: [{ event: 'x', on: 'gone' }] }, /"gone" düğmesi yok/],
    ['kullanıcı olmayan alıcı', { notifies: [{ id: 'a', on: 'create', to: ['stageId'], title: 'x' }] }, /kullanıcı bağlantısı/],
    ['tarih olmayan hatırlatma', { reminders: [{ id: 'a', date: 'name', to: ['ownerId'], title: 'x' }] }, /tarih alanı olmalı/],
    ['başka modüle göre pano', { board: { by: 'ownerId' } }, /bu modüldeki bir kayda bağlantı/],
    ['evet/hayır olmayan işaret', { requiredBy: { field: 'stageId', rules: { chance: 'revenue' } } }, /evet\/hayır alanı olmalı/],
    ['sayı olmayan ölçü', { measures: [{ name: 'm', left: 'name', right: 'chance' }] }, /sayı alanı ya da belge toplamı değil/],
    ['pano adresiyle çakışan düğme', { board: { by: 'status' }, transitions: [{ id: 'move', label: 'Taşı', from: ['open'], to: 'won' }] }, /ekran adresi bu adı kullanır/],
  ])('%s reddedilir', (_name, next, message) => {
    expect(() => workspace(next)).toThrow(message)
  })

  it('yayımlanan olay ve kendi kayıtları kuralı sonradan kaldırılamaz', () => {
    const w = workspace({ publishes: [{ event: 'deal-won', on: 'win' }], ownership: { field: 'ownerId' } })
    expect(() => w.update({ publishes: [] })).toThrow(/sonradan kaldırılamaz/)
    const { ownership: _gone, ...open } = w.saved()
    expect(() => updateEntityFrom({ root: w.root, module: 'servis', definition: open })).toThrow(/kendi kayıtları kuralı/)
  })

  it('salt okunur sahip: komut girdisinde yoktur, sahipsiz kayıt herkese açılmaz', () => {
    const w = workspace()
    const definition: EntityDefinition = {
      version: 1,
      name: 'car',
      label: 'Araç',
      pluralLabel: 'Araçlar',
      fields: [
        { name: 'name', type: 'text', required: true, label: 'Ad' },
        { name: 'driverId', type: 'relation', label: 'Sürücü', target: 'base.user', readOnly: true },
      ],
      ownership: { field: 'driverId' },
    }
    makeEntityFrom({ root: w.root, module: 'servis', definition }).apply()
    const app = w.read('application/car.ts')
    expect(app).not.toContain('assignOwner')
    expect(app).not.toContain('{ driver_id: null }')
    expect(app).toContain('{ driver_id: me }')
    expect(w.read('presentation/http/controllers/car.controller.ts')).not.toContain('withMe')
  })

  it('komut satırı --features ile aynı bölümleri alır; yanlış ad söylenir', () => {
    const { root, read } = workspace()
    const out: string[] = []
    const atlas = (features: string) =>
      run(['make:entity', 'servis', 'visit', '--fields', 'name:text!=Ad,ownerId:relation(base.user)~me=Sahip,visitOn:date=Tarih', '--features', features], { cwd: root, out: (l) => out.push(l), err: (l) => out.push(l) })
    expect(atlas('{"kalendar":{}}')).not.toBe(0)
    expect(out.at(-1)).toContain('"kalendar" bölümü yok')
    expect(atlas('{"calendar":{"date":"visitOn"},"timeline":true}'), out.at(-1)).toBe(0)
    expect(JSON.parse(read('builder/visit.json'))).toMatchObject({ calendar: { date: 'visitOn' }, timeline: true })
    expect(read('presentation/http/controllers/visit.controller.ts')).toContain("ctx.userId ?? ''")
  })
})
