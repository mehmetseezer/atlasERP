import { describe, expect, it } from 'vitest'
import { processSteps, stateTone, type ProcessMachine } from '../src/index.ts'

const opportunity: ProcessMachine = {
  initial: 'open',
  states: [
    { id: 'open', label: 'Açık' },
    { id: 'quoted', label: 'Teklif' },
    { id: 'won', label: 'Kazanıldı', tone: 'success' },
    { id: 'lost', label: 'Kaybedildi', tone: 'danger', aside: true },
  ],
  transitions: [
    { from: ['open', 'quoted'], to: 'quoted' },
    { from: ['open', 'quoted'], to: 'won' },
    { from: ['open', 'quoted'], to: 'lost' },
    { from: ['quoted', 'won', 'lost'], to: 'open' },
  ],
}
const show = (m: ProcessMachine, status: string) => processSteps(m, status).map((s) => `${s.label}:${s.state}`)

describe('süreç adımları', () => {
  it('yan durum, kayıt orada değilse görünmez', () => {
    expect(show(opportunity, 'open')).toEqual(['Açık:current', 'Teklif:todo', 'Kazanıldı:todo'])
  })
  it('kaybedilen fırsat kazanılmış ya da teklif verilmiş görünmez', () => {
    expect(show(opportunity, 'lost')).toEqual(['Açık:done', 'Kaybedildi:current'])
  })
  it('zorunlu yol tamamlandı görünür; onay beklemeye tanımdaki önceki durumdan gelinir', () => {
    const leave: ProcessMachine = {
      initial: 'draft',
      states: ['draft', 'submitted', 'pending_approval', 'approved'].map((id) => ({ id, label: id, aside: id === 'pending_approval' })),
      transitions: [{ from: ['draft'], to: 'submitted' }, { from: ['submitted'], to: 'approved' }],
    }
    expect(show(leave, 'pending_approval')).toEqual(['draft:done', 'submitted:done', 'pending_approval:current'])
    expect(show(leave, 'approved')).toEqual(['draft:done', 'submitted:done', 'approved:current'])
    expect(show(leave, 'submitted')).toEqual(['draft:done', 'submitted:current', 'approved:todo'])
  })
  it('renk verilmemişse nötrdür', () => {
    expect([stateTone(opportunity, 'won'), stateTone(opportunity, 'open'), stateTone(opportunity, 'yok')]).toEqual(['success', 'neutral', 'neutral'])
  })
})
