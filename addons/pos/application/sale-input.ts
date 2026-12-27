/** Kasa ekranından gelen satış girdisinin okunması. Tutarlar metindir; virgül kabul edilir. */
import { isValidTckn, isValidVkn, __ } from '@atlas/kernel'
import { ID, InputReader } from '@atlas/sdk'
import type { BuyerInput, CartLineInput, CheckoutInput, PaymentInput, PaymentMethodDto } from '../contracts/index.ts'

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const MONEY = /^\d{1,11}([.,]\d{1,2})?$/
export const QTY = /^\d{1,9}([.,]\d{1,3})?$/
export const UOM = /^[A-Z0-9]{1,3}$/
export const GIFT_CODE = /^[A-Z0-9-]{4,30}$/
const PERCENT = /^\d{1,3}([.,]\d{1,2})?$/
const MAX_LINES = 200

export const decimal = (r: InputReader, path: string, pattern: RegExp, message: string, required = true): string =>
  (r.text(path, { required, pattern, patternMessage: message }) ?? '').replace(',', '.')
export const amount = (r: InputReader, path: string, required = true) => decimal(r, path, MONEY, __('en çok 2 ondalıklı tutar'), required)
export function positive(r: InputReader, path: string, value: string): string {
  if (value && Number(value) === 0) r.issues.push({ path, message: __('sıfırdan büyük olmalı') })
  return value
}
export const quantity = (r: InputReader) => positive(r, 'qty', decimal(r, 'qty', QTY, __('en çok 3 ondalıklı miktar')))

/** Dizi alanı: her öğe kendi okuyucusuyla okunur. */
export function each<T>(r: InputReader, input: unknown, path: string, read: (item: InputReader) => T, optional = false): T[] {
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>)[path] : undefined
  if (!Array.isArray(raw) || !raw.length) {
    if (!optional) r.issues.push({ path, message: __('en az bir satır gerekli') })
    return []
  }
  if (raw.length > MAX_LINES) {
    r.issues.push({ path, message: __('en çok {MAX_LINES} satır', { MAX_LINES }) })
    return []
  }
  return raw.map((x, i) => {
    const item = new InputReader(x)
    const value = read(item)
    for (const issue of item.issues) r.issues.push({ path: `${path}.${i}.${issue.path}`, message: issue.message })
    return value
  })
}

export const readUuid = (r: InputReader) => (r.text('uuid', { required: true, pattern: UUID }) ?? '').toLowerCase()
export const readRegister = (r: InputReader) => r.text('registerId', { required: true, pattern: ID }) ?? ''

export function readCartLine(r: InputReader): CartLineInput {
  const discountRate = decimal(r, 'discountRate', PERCENT, __('en çok 2 ondalıklı yüzde'), false)
  r.range('discountRate', discountRate, { max: '100' })
  const barcode = r.text('barcode', { max: 60 })
  return {
    variantId: r.text('variantId', { required: true, pattern: ID }) ?? '',
    uomCode: r.text('uomCode', { required: true, pattern: UOM }) ?? '',
    qty: quantity(r),
    unitPrice: amount(r, 'unitPrice'),
    ...(discountRate && Number(discountRate) ? { discountRate } : {}),
    ...(barcode ? { barcode } : {}),
  }
}

export function readPayment(r: InputReader): PaymentInput {
  const method = (r.text('method', { required: true, pattern: /^(cash|card|gift)$/ }) ?? '') as PaymentMethodDto
  const tendered = amount(r, 'tendered', false)
  const cardLast4 = r.text('cardLast4', { pattern: /^\d{4}$/, patternMessage: __('kartın son 4 hanesi') })
  const authCode = r.text('authCode', { max: 20 })
  const giftCode = r.text('giftCode', { required: method === 'gift', pattern: GIFT_CODE })
  return {
    method,
    amount: positive(r, 'amount', amount(r, 'amount')),
    ...(tendered ? { tendered } : {}),
    ...(cardLast4 ? { cardLast4 } : {}),
    ...(authCode ? { authCode } : {}),
    ...(giftCode ? { giftCode } : {}),
  }
}

function readBuyer(r: InputReader): BuyerInput {
  const b = r.nested('buyer')
  const taxOffice = b.text('taxOffice', { max: 100 })
  const email = b.text('email', { max: 200, pattern: /^\S+@\S+\.\S+$/, patternMessage: __('geçerli bir e-posta') })
  const value = {
    taxId: b.text('taxId', { required: true, pattern: /^\d{10,11}$/, patternMessage: __('VKN (10 hane) ya da TCKN (11 hane)') }) ?? '',
    name: b.text('name', { required: true, max: 200 }) ?? '',
    street: b.text('street', { required: true, max: 500 }) ?? '',
    district: b.text('district', { required: true, max: 100 }) ?? '',
    city: b.text('city', { required: true, max: 100 }) ?? '',
    ...(taxOffice ? { taxOffice } : {}),
    ...(email ? { email } : {}),
  }
  if (/^\d{10,11}$/.test(value.taxId) && !(value.taxId.length === 10 ? isValidVkn : isValidTckn)(value.taxId)) b.issues.push({ path: 'taxId', message: __('numara doğrulanamadı; rakamları kontrol edin') })
  r.absorb('buyer', b)
  return value
}

export function readCheckout(input: unknown): CheckoutInput & { deferStock?: boolean } {
  const r = new InputReader(input)
  const partnerId = r.text('partnerId', { pattern: ID })
  const approvalId = r.text('approvalId', { pattern: ID })
  const ecrReceiptNo = r.text('ecrReceiptNo', { max: 30 })
  const offlineAt = r.text('offlineAt', { pattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/ })
  const deferStock = r.bool('deferStock') ?? false
  const value = {
    uuid: readUuid(r),
    registerId: readRegister(r),
    lines: each(r, input, 'lines', readCartLine),
    payments: each(r, input, 'payments', readPayment, true),
    ...(partnerId ? { partnerId } : {}),
    ...((input as { buyer?: unknown } | null)?.buyer ? { buyer: readBuyer(r) } : {}),
    ...(approvalId ? { approvalId } : {}),
    ...(ecrReceiptNo ? { ecrReceiptNo } : {}),
    ...(offlineAt ? { offlineAt } : {}),
    ...(deferStock ? { deferStock } : {}),
  }
  r.done()
  return value
}
