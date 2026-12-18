/**
 * Cari kartı kuralları (Modül Kitapçığı contacts, "İş kuralları" 2–4). Saf fonksiyonlar;
 * veri erişimi ve başka modül sorgusu yoktur.
 */
import { isValidIban, isValidTckn, isValidVkn, normalizeIban } from '@atlas/kernel'

export type PartnerKind = 'company' | 'person'
export type PartnerRole = 'customer' | 'supplier' | 'prospect'
export type RiskStatus = 'normal' | 'watch' | 'blocked'
export type AddressType = 'invoice' | 'delivery' | 'head_office' | 'branch' | 'other'
export type PersonRole = 'purchasing' | 'accounting' | 'logistics' | 'management'

export const PARTNER_KINDS: readonly PartnerKind[] = ['company', 'person']
export const PARTNER_ROLES: readonly PartnerRole[] = ['customer', 'supplier', 'prospect']
export const ADDRESS_TYPES: readonly AddressType[] = ['invoice', 'delivery', 'head_office', 'branch', 'other']
export const PERSON_ROLES: readonly PersonRole[] = ['purchasing', 'accounting', 'logistics', 'management']

export const RISK_STATUSES: readonly RiskStatus[] = ['normal', 'watch', 'blocked']
export const RISK_LABELS: Record<RiskStatus, string> = { normal: 'Normal', watch: 'İzlemede', blocked: 'Bloke' }

export const PARTNER_CODE = /^[A-Z0-9][A-Z0-9._-]{0,29}$/

export interface TaxIdentityInput {
  readonly kind: PartnerKind
  readonly countryCode: string
  readonly taxNumber: string
  readonly nationalId: string
  readonly taxOfficeId: string
  readonly foreignTaxId: string
}

type Issue = { path: string; message: string }

/**
 * Kural 2: Türkiye'deki tüzel kişide VKN ve vergi dairesi, gerçek kişide TCKN zorunlu
 * (vergi mükellefi şahıs VKN de girebilir). Yurt dışı caride VKN aranmaz.
 */
export function taxIdentityIssues(input: TaxIdentityInput): Issue[] {
  const issues: Issue[] = []
  if (input.taxNumber && !isValidVkn(input.taxNumber))
    issues.push({ path: 'taxNumber', message: 'geçerli bir VKN değil (10 hane, kontrol hanesi tutmuyor)' })
  if (input.nationalId && !isValidTckn(input.nationalId))
    issues.push({ path: 'nationalId', message: 'geçerli bir TCKN değil (11 hane, kontrol hanesi tutmuyor)' })
  if (input.countryCode !== 'TR') return issues
  if (input.kind === 'company') {
    if (!input.taxNumber) issues.push({ path: 'taxNumber', message: 'Türkiye’deki tüzel kişide zorunlu' })
    if (!input.taxOfficeId) issues.push({ path: 'taxOfficeId', message: 'VKN ile birlikte zorunlu' })
  } else {
    if (!input.nationalId) issues.push({ path: 'nationalId', message: 'Türkiye’deki gerçek kişide zorunlu' })
    if (input.taxNumber && !input.taxOfficeId) issues.push({ path: 'taxOfficeId', message: 'VKN girildiğinde zorunlu' })
  }
  return issues
}

/** Kural 4: IBAN, TR için 26 karakter ve mod-97; diğer ülkeler için ülke uzunluk tablosu. */
export function ibanIssue(raw: string): string | undefined {
  const iban = normalizeIban(raw)
  if (!/^[A-Z]{2}/.test(iban)) return 'ülke koduyla başlamalı (TR…)'
  if (iban.startsWith('TR') && iban.length !== 26) return 'TR IBAN 26 karakter olmalı'
  return isValidIban(iban) ? undefined : 'geçerli bir IBAN değil (kontrol hanesi tutmuyor)'
}

/** Cari kartının bilgi eksikleri (kartta uyarı; kural 5 fatura adresi). */
export function missingInfo(p: {
  hasInvoiceAddress: boolean
  email: string
  phone: string
  roles: readonly PartnerRole[]
}): string[] {
  const out: string[] = []
  if (!p.hasInvoiceAddress && (p.roles.includes('customer') || p.roles.includes('supplier')))
    out.push('Fatura adresi yok; bu cariye fatura kesilemez.')
  if (!p.email && !p.phone) out.push('Telefon veya e-posta girilmemiş.')
  return out
}
