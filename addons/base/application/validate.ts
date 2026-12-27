import { __ } from '@atlas/kernel'
import { EMAIL, InputReader } from '@atlas/sdk'
import type { CompanyInput } from '../contracts/index.ts'
import { taxNumberIssue } from '../domain/tax-number.ts'

export { EMAIL, ID, InputReader } from '@atlas/sdk'

export const PERMISSION = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/

export function readCompany(r: InputReader): CompanyInput {
  const taxNumber = r.text('taxNumber', { max: 11 }) ?? ''
  const taxIssue = taxNumberIssue(taxNumber)
  if (taxIssue) r.issues.push({ path: 'taxNumber', message: taxIssue })
  const optional = <K extends keyof CompanyInput>(key: K, value: CompanyInput[K] | undefined) =>
    value === undefined ? {} : ({ [key]: value } as Pick<CompanyInput, K>)
  return {
    code:
      r.text('code', {
        required: true,
        max: 20,
        pattern: /^[A-Z0-9_-]+$/,
        patternMessage: __('büyük harf, rakam, - ve _'),
      }) ?? '',
    legalName: r.text('legalName', { required: true, max: 250 }) ?? '',
    ...optional('tradeName', r.text('tradeName', { max: 120 })),
    taxNumber,
    ...optional('taxOffice', r.text('taxOffice', { max: 120 })),
    ...optional(
      'mersisNo',
      r.text('mersisNo', {
        max: 16,
        pattern: /^\d{16}$/,
        patternMessage: __('16 haneli olmalı'),
      })
    ),
    ...optional('address', r.text('address', { max: 500 })),
    ...optional('phone', r.text('phone', { max: 30 })),
    ...optional(
      'email',
      r.text('email', {
        max: 254,
        pattern: EMAIL,
        patternMessage: __('geçerli bir e-posta değil'),
      })
    ),
    ...optional(
      'currencyCode',
      r.text('currencyCode', {
        max: 3,
        pattern: /^[A-Z]{3}$/,
        patternMessage: __('ISO 4217 kodu olmalı'),
      })
    ),
    ...optional('timezone', r.text('timezone', { max: 64 })),
    ...optional('fiscalYearStart', r.int('fiscalYearStart', { min: 1, max: 12 })),
  }
}
