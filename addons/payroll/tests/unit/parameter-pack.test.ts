/** Hazır parametre paketi: değerler geçerli biçimde, dönemler çakışmaz, vergi tarifesi tebliğdeki toplamları verir. */
import { describe, expect, it } from 'vitest'
import { Legal, parameterIssue, tariffTax, tl, type ParameterCode } from '../../domain/legal.ts'
import { parameterPack } from '../../infrastructure/parameter-pack.ts'

const versions = parameterPack().parameters.map((p) => ({ name: p.name!, validFrom: p.validFrom!, validTo: p.validTo ?? null, value: p.value! }))

describe('payroll · hazır parametre paketi', () => {
  it('değerler geçerli biçimdedir ve aynı parametrenin dönemleri çakışmaz', () => {
    for (const v of versions) expect(parameterIssue(v.name as ParameterCode, v.value), v.name).toBeUndefined()
    const sorted = versions.toSorted((a, b) => (a.name + a.validFrom < b.name + b.validFrom ? -1 : 1))
    for (const [i, v] of sorted.entries()) {
      const next = sorted[i + 1]
      if (next?.name === v.name) expect(v.validTo && v.validTo < next.validFrom, `${v.name} ${next.validFrom}`).toBe(true)
    }
  })
  it('2027 ücret tarifesinin dilim sonu vergileri tebliğdeki tutarlardır', () => {
    const tariff = new Legal(versions, '2027-01-31').brackets('gv_dilimleri')
    const tax = (base: string) => tariffTax(tl(base), tariff).toDecimalString()
    expect(['240000', '500000', '1900000', '6700000'].map(tax)).toEqual(['36000.00', '88000.00', '466000.00', '2146000.00'])
  })
})
