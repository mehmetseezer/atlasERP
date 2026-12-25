/** İhtiyaç profili: gün gün öngörülen stok. */
import { describe, expect, it } from 'vitest'
import { profileDays } from '../../application/mrp-queries.ts'
import type { MrpRequirementRow } from '../../application/mrp-rows.ts'

const row = (over: Partial<MrpRequirementRow>) => ({ demand_kind: '', demand_date: '', supply_kind: '', supply_date: '', qty: '0.000', ...over }) as MrpRequirementRow

describe('manufacturing · İhtiyaç profili', () => {
  it('giriş ve çıkışları güne toplar, günü geçmişi plan gününe yazar, emniyet stoğunu harcamaz', () => {
    const profile = profileDays(
      [
        row({ demand_kind: 'sales', demand_date: '2027-03-01', supply_kind: 'on_hand', supply_date: '2027-03-05', qty: '4.000' }),
        row({ demand_kind: 'safety', demand_date: '2027-03-05', supply_kind: 'on_hand', supply_date: '2027-03-05', qty: '2.000' }),
        row({ demand_kind: 'work_order', demand_date: '2027-03-10', supply_kind: 'planned', supply_date: '2027-03-09', qty: '7.000' }),
        row({ demand_kind: 'sales', demand_date: '2027-03-12', qty: '3.000' }),
      ],
      '2027-03-05'
    )
    expect(profile).toEqual({
      onHand: '6.000',
      safetyStock: '2.000',
      days: [
        { date: '2027-03-05', incoming: '0.000', outgoing: '4.000', balance: '2.000' },
        { date: '2027-03-09', incoming: '7.000', outgoing: '0.000', balance: '9.000' },
        { date: '2027-03-10', incoming: '0.000', outgoing: '7.000', balance: '2.000' },
        { date: '2027-03-12', incoming: '0.000', outgoing: '3.000', balance: '-1.000' },
      ],
    })
  })
})
