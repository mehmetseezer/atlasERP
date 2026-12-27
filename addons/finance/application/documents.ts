/** Tahsilat/ödeme ve kasa-banka fişinin ortak girdi okuyucuları. */
import { Money, ValidationError, convertMoney, __ } from '@atlas/kernel'
import { ID, InputReader, type InputIssue } from '@atlas/sdk'
import { DATE, LOCAL_CURRENCY, type FinanceDeps } from './deps.ts'

export type Ref = { id: string; version: number }

/** "1250", "1250,50" → "1250.50"; binlik ayırıcı kabul edilmez (1.250 belirsizdir). */
export function readAmount(r: InputReader, path: string, required = true): string {
  const v = r.text(path, {
    required,
    pattern: /^\d{1,12}(?:[.,]\d{1,2})?$/,
    patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar'),
  })
  return (v ?? '').replace(',', '.')
}

export const readDate = (r: InputReader, path: string) =>
  r.text(path, { pattern: DATE, patternMessage: __('YYYY-AA-GG') }) || undefined
export const readId = (r: InputReader, path: string) => r.text(path, { pattern: ID }) || undefined

export function readRef(r: InputReader): Ref {
  return {
    id: r.text('id', { required: true, pattern: ID }) ?? '',
    version: r.int('version', { required: true, min: 1 }) ?? 0,
  }
}

/** Okuyucuyu komut `validate` işlevine çevirir. */
export const validator =
  <T>(read: (r: InputReader, input: unknown) => T) =>
  (input: unknown): T => {
    const r = new InputReader(input)
    const v = read(r, input)
    r.done()
    return v
  }

export function failOn(issues: readonly InputIssue[]): void {
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), [...issues])
}

/** Tutarı belge tarihindeki kurla yerel paraya çevirir. */
export async function localAmount(
  deps: FinanceDeps,
  amount: Money,
  date: string
): Promise<{ rate: string; local: string }> {
  if (amount.currency === LOCAL_CURRENCY) return { rate: '1', local: amount.toDecimalString() }
  const rate = await deps.refs.rate(amount.currency, date)
  if (!rate)
    throw new ValidationError(__('Geçersiz girdi'), [
      { path: 'date', message: __('{date} için {currency} kuru yok; önce kuru girin', { date, currency: amount.currency }) },
    ])
  return { rate, local: convertMoney(amount, rate, LOCAL_CURRENCY).toDecimalString() }
}
