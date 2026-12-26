import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { applyPreset, includeViewing, sourceText } from '../js/modules/access_editor.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { hasRestarted } from '../js/modules/restart_watch.js'

const box = (value: string, role: boolean, checked = role, disabled = false) => ({
  value,
  checked,
  disabled,
  dataset: { role: role ? '1' : '0', view: value.endsWith('.read') ? '1' : '0' },
})
const group = (...boxes: ReturnType<typeof box>[]) => {
  const el = { querySelectorAll: () => boxes }
  for (const b of boxes) Object.assign(b, { closest: () => el })
  return el
}

describe('yetki düzenleyici', () => {
  it('hazır düzeyler yalnızca düzenlenebilen kutuları değiştirir', () => {
    const boxes = [box('a.b.read', false), box('a.b.update', true), box('a.b.lock', false, false, true)]
    const state = (preset: string) => {
      applyPreset(group(...boxes), preset)
      return boxes.map((b) => b.checked)
    }
    expect(state('all')).toEqual([true, true, false])
    expect(state('view')).toEqual([true, false, false])
    expect(state('role')).toEqual([false, true, false])
    expect(state('none')).toEqual([false, false, false])
  })

  it('işlem izni açılınca kaydın görüntüleme izni de açılır', () => {
    const [read, update] = [box('a.b.read', false), box('a.b.update', false, true)]
    group(read, update)
    includeViewing(update)
    expect(read.checked).toBe(true)
  })

  it('iznin kaynağı yazılır', () => {
    expect(sourceText(box('a.b.read', true), 'Satış')).toBe('Rolden: Satış')
    expect(sourceText(box('a.b.read', true, false), 'Satış')).toBe('Kişiye özel kapatıldı')
    expect(sourceText(box('a.b.read', false, true), '')).toBe('Kişiye özel verildi')
  })
})

describe('yeniden başlatma bekleyişi', () => {
  const answer = (startedAt: string) => async () => ({ ok: true, json: async () => ({ startedAt }) })
  it('yalnızca yeni süreç yanıt verince biter', async () => {
    expect(await hasRestarted('/durum', 'eski', answer('eski'))).toBe(false)
    expect(await hasRestarted('/durum', 'eski', async () => { throw new Error('kapalı') })).toBe(false)
    expect(await hasRestarted('/durum', 'eski', answer('yeni'))).toBe(true)
  })
})
