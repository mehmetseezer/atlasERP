/** Parametrelerin okunması ve eksiklerin kullanıcıya adıyla söylenmesi (iş kuralı 1, kabul kriteri 7). */
import { __ } from '@atlas/kernel'
import { ParameterNameOptions } from '../contracts/index.ts'
import { Legal, type ParameterCode } from '../domain/legal.ts'
import type { PayrollTables } from './tables.ts'

export async function legalReader(t: Pick<PayrollTables, 'parameters'>): Promise<(date: string) => Legal> {
  const versions = (await t.parameters.find()).map((r) => ({ name: r.name, validFrom: r.valid_from, validTo: r.valid_to, value: r.value }))
  return (date) => new Legal(versions, date)
}
const label = (code: string) => ParameterNameOptions.find((o) => o.value === code)?.label ?? code
export const missingText = (legal: Legal, codes: Iterable<ParameterCode>): string[] =>
  legal.missing(codes).map((c) => __('Yasal parametre eksik: {label} ({value}), {reverse} tarihinde geçerli değer yok.', { label: label(c), value: c, reverse: legal.date.split('-').reverse().join('.') }))
