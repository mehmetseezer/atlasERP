/** Hazır parametre paketi (iş kuralı 1): dosyadaki değerler şirkete eklenir, var olan kayda dokunulmaz. */
import type { CommandHandlerRegistration } from '@atlas/sdk'
import { LoadParameterPack, type IncentiveInput, type PackResultDto, type ParameterInput } from '../contracts/index.ts'
import type { PayrollTables } from './tables.ts'

export interface ParameterPack {
  readonly parameters: readonly ParameterInput[]
  readonly incentives: readonly IncentiveInput[]
}

export const loadParameterPack = (t: PayrollTables, read: () => ParameterPack): CommandHandlerRegistration<Record<string, never>, PackResultDto> => ({
  command: LoadParameterPack,
  access: { permission: 'payroll.parameter.create' },
  async handle(_input, ctx) {
    const pack = read()
    const now = ctx.now().toISOString()
    const stamp = () => ({ id: ctx.newId(), company_id: ctx.companyId!, version: 1, created_at: now, updated_at: now })
    let [added, skipped] = [0, 0]
    for (const p of pack.parameters) {
      if (await t.parameters.count({ name: p.name, valid_from: p.validFrom })) skipped++
      else {
        await t.parameters.insert({ ...stamp(), name: p.name, valid_from: p.validFrom, valid_to: p.validTo ?? null, value: p.value, source: p.source ?? '' })
        added++
      }
    }
    for (const i of pack.incentives) {
      if (await t.incentives.count({ code: i.code })) skipped++
      else {
        await t.incentives.insert({ ...stamp(), code: i.code, name: i.name, law_no: i.lawNo ?? '', document_type: i.documentType ?? '', method: i.method, rate: i.rate, base: i.base, valid_from: i.validFrom, valid_to: i.validTo ?? null, is_active: 1 })
        added++
      }
    }
    ctx.audit.resource('payroll.parameter', ctx.companyId!)
    return { added, skipped }
  },
})
