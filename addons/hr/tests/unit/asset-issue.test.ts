/** Zimmetler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readAssetIssueInput } from '../../application/asset-issue.ts'
import { AssetIssueMachine } from '../../contracts/index.ts'

const VALID = { employeeId: 'kayit-1', item: 'Örnek verilen eşya', category: 'computer', assetRef: 'Örnek demirbaş no', serialNo: 'Örnek seri no', issuedOn: '2026-01-31', dueOn: '2026-01-31', issueCondition: 'Örnek teslimdeki durumu', issuedByUserId: 'kayit-1', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readAssetIssueInput(r)
  return { value, issues: r.issues }
}

describe('hr · Zimmet girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'item', 'category', 'issuedOn']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, category: 'listede-yok!' }).issues.map((i) => i.path)).toContain('category')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = AssetIssueMachine.states.map((s) => s.id) as string[]
    expect(AssetIssueMachine.initial).toBe(ids[0])
    for (const t of AssetIssueMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
