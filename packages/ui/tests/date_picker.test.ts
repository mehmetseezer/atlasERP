import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { registerDatePicker } from '../js/components/date_picker.js'

interface Cell {
  iso?: string
  empty?: boolean
  disabled?: unknown
}

function picker(config: { value?: string; min?: string; max?: string }): { cells: Cell[] } {
  let factory: ((c: typeof config) => { cells: Cell[] }) | undefined
  registerDatePicker({ data: (_: string, f: typeof factory) => (factory = f) })
  return factory!(config)
}
const days = (config: Parameters<typeof picker>[0]) => picker(config).cells.filter((c) => !c.empty)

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
})
