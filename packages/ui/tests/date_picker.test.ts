import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { addMonths, parseTyped, registerDatePicker } from '../js/components/date_picker.js'

interface Cell {
  iso?: string
  outside?: boolean
  disabled?: unknown
}
interface Picker {
  cells: Cell[]
  monthCells: { index: number; disabled: boolean }[]
  yearCells: { year: number; disabled: boolean }[]
  view: string
  month: number
  year: number
  value: string
  text: string
  problem: string
  show(view: string): void
  onToday: boolean
  shift(step: number, view?: string): void
  goToday(): void
  pickMonth(index: number): void
  pickYear(year: number): void
  typed(text: string): void
  commit(): void
}
interface Config {
  value?: string
  min?: string
  max?: string
}

function picker(config: Config): { p: Picker; validity: () => string; changes: string[] } {
  let factory: ((c: Config) => Picker) | undefined
  registerDatePicker({ data: (_: string, f: typeof factory) => (factory = f) })
  let message = ''
  const changes: string[] = []
  const p = Object.assign(Object.defineProperties({}, Object.getOwnPropertyDescriptors(factory!(config))) as Picker, {
    $refs: { input: { setCustomValidity: (m: string) => (message = m), focus: () => undefined } },
    $root: { dispatchEvent: (e: CustomEvent<{ value: string }>) => changes.push(e.detail.value) },
  })
  return { p, validity: () => message, changes }
}
const days = (config: Config) => picker(config).p.cells.filter((c) => !c.outside)
const now = new Date(2026, 11, 25)

describe('atlasDatePicker', () => {
  it('sınır verilmeyince her gün seçilebilir (disabled false olmalı; boş metin Alpine için devre dışıdır)', () => {
    const cells = days({ value: '2026-12-16', min: '', max: '' })
    expect(cells).toHaveLength(31)
    expect(cells.every((c) => c.disabled === false)).toBe(true)
  })

  it('min ve max dışındaki günler seçilemez', () => {
    const open = days({ value: '2026-12-16', min: '2026-12-10', max: '2026-12-20' }).filter((c) => !c.disabled)
    expect([open[0]?.iso, open.at(-1)?.iso]).toEqual(['2026-12-10', '2026-12-20'])
  })

  it('ay ve yıl listeden seçilir, sonra günlere dönülür', () => {
    const { p } = picker({ value: '2026-12-16' })
    p.show('years')
    p.shift(-1)
    expect(p.yearCells.map((y) => y.year)).toContain(2014)
    p.pickYear(2014)
    p.show('months')
    p.pickMonth(1)
    expect([p.view, p.year, p.month]).toEqual(['days', 2014, 1])
    expect(p.cells.filter((c) => !c.outside)).toHaveLength(28)
    expect(p.value).toBe('2026-12-16')
  })

  it('tamamı sınır dışında kalan ay ve yıl seçilemez', () => {
    const { p } = picker({ value: '2026-06-16', min: '2026-03-31', max: '2027-01-01' })
    expect(p.monthCells.filter((m) => m.disabled).map((m) => m.index)).toEqual([0, 1])
    expect(p.yearCells.filter((y) => !y.disabled).map((y) => y.year)).toEqual([2026, 2027])
  })

  it('yazılan tarih takvimi izletir, alandan çıkınca düzenlenir ve bir kez duyurulur', () => {
    const { p, changes } = picker({})
    p.typed('5/3/2025')
    expect([p.value, p.month, p.year]).toEqual(['2025-03-05', 2, 2025])
    p.commit()
    p.commit()
    expect([p.text, changes]).toEqual(['05.03.2025', ['2025-03-05']])
  })

  it('geçersiz tarihte metin kalır, uyarı çıkar ve form gönderilemez; düzeltince uyarı kalkar', () => {
    const { p, validity } = picker({ value: '2026-12-16' })
    p.typed('31.02.2026')
    expect(p.problem).toBe('')
    expect(validity()).not.toBe('')
    p.commit()
    expect([p.text, p.value]).toEqual(['31.02.2026', ''])
    expect(p.problem).toContain('Geçerli bir tarih')
    p.typed('28.02.2026')
    p.commit()
    expect([p.problem, validity(), p.value]).toEqual(['', '', '2026-02-28'])
  })

  it('sınır dışı yazılan tarih reddedilir, dokunulmamış kayıtlı değer korunur', () => {
    const { p } = picker({ value: '2026-12-01', min: '2026-12-10' })
    p.commit()
    expect([p.value, p.problem]).toEqual(['2026-12-01', ''])
    p.typed('02.12.2026')
    p.commit()
    expect(p.problem).toBe('Tarih 10.12.2026 veya sonrası olmalı.')
  })
})

describe('Fluent 2 düzeni', () => {
  it('bölmeler ayrı atlar; yıl seçilince ay seçimine dönülür', () => {
    const { p } = picker({ value: '2026-12-16' })
    p.shift(1, 'days')
    expect([p.year, p.month]).toEqual([2027, 0])
    p.shift(-1, 'months')
    expect([p.year, p.month]).toEqual([2026, 0])
    p.show('years')
    p.pickYear(2024)
    expect([p.view, p.year]).toEqual(['months', 2024])
  })

  it('"Bugüne git" seçimi değiştirmez', () => {
    const { p, changes } = picker({ value: '2020-03-05' })
    p.goToday()
    expect([p.onToday, p.value, changes]).toEqual([true, '2020-03-05', []])
  })
})

describe('parseTyped', () => {
  it.each([
    ['16.12.2026', '2026-12-16'],
    ['1-2-2026', '2026-02-01'],
    ['16122026', '2026-12-16'],
    ['161226', '2026-12-16'],
    ['16.12', '2026-12-16'],
    ['16.12.85', '1985-12-16'],
    ['2026-12-16', '2026-12-16'],
    ['29.02.2028', '2028-02-29'],
    ['15', '2026-12-15'],
    ['1503', '2026-03-15'],
    ['b', '2026-12-25'],
    ['Bugün', '2026-12-25'],
    ['dün', '2026-12-24'],
    ['YARIN', '2026-12-26'],
    ['+30', '2027-01-24'],
    ['-2h', '2026-12-11'],
    ['+2a', '2027-02-25'],
    ['+1y', '2027-12-25'],
  ])('%s → %s', (text, iso) => expect(parseTyped(text, now)).toBe(iso))

  it.each(['', '29.02.2026', '16.13.2026', '12/31/2026', '16.12.202', '16.12.0202', '32', 'öbür gün', '+5x', '+9999y'])('"%s" kabul edilmez', (text) =>
    expect(parseTyped(text, now)).toBe(''))
})

describe('takvim hesapları', () => {
  it('ay eklerken olmayan gün ayın son gününe iner', () => {
    expect(addMonths(new Date(2027, 0, 31), 1)).toEqual(new Date(2027, 1, 28))
    expect(addMonths(new Date(2028, 1, 29), 12)).toEqual(new Date(2029, 1, 28))
  })
})
