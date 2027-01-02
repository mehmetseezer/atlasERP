/**
 * Cari kartı kuralları (Modül Kitapçığı contacts, "İş kuralları" 2–4). Saf fonksiyonlar;
 * veri erişimi ve başka modül sorgusu yoktur.
 */
import { isValidIban, isValidTckn, isValidVkn, normalizeIban, __, translated } from '@atlas/kernel'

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
export const RISK_LABELS: Record<RiskStatus, string> = translated({ normal: 'Normal', watch: 'İzlemede', blocked: 'Bloke' })

export const PARTNER_CODE = /^[A-Z0-9][A-Z0-9._-]{0,29}$/

export interface TaxIdentityInput {
  readonly kind: PartnerKind
  readonly countryCode: string
  readonly taxNumber: string
  readonly nationalId: string
  readonly taxOfficeId: string
  readonly foreignTaxId: string
  /** Yalnızca potansiyel müşteri: vergi kimliği sonradan girilir */
  readonly prospectOnly?: boolean
}

type Issue = { path: string; message: string }

/**
 * Kural 2: Türkiye'deki tüzel kişide VKN ve vergi dairesi, gerçek kişide TCKN zorunlu
 * (vergi mükellefi şahıs VKN de girebilir). Yurt dışı caride ve yalnızca potansiyel müşteri olan kartta
 * zorunlu değildir; girilen numara yine doğrulanır.
 */
export function taxIdentityIssues(input: TaxIdentityInput): Issue[] {
  const issues: Issue[] = []
  if (input.taxNumber && !isValidVkn(input.taxNumber))
    issues.push({ path: 'taxNumber', message: __('geçerli bir VKN değil (10 hane, kontrol hanesi tutmuyor)') })
  if (input.nationalId && !isValidTckn(input.nationalId))
    issues.push({ path: 'nationalId', message: __('geçerli bir TCKN değil (11 hane, kontrol hanesi tutmuyor)') })
  if (input.countryCode !== 'TR' || input.prospectOnly) return issues
  if (input.kind === 'company') {
    if (!input.taxNumber) issues.push({ path: 'taxNumber', message: __('Türkiye’deki tüzel kişide zorunlu') })
    if (!input.taxOfficeId) issues.push({ path: 'taxOfficeId', message: __('VKN ile birlikte zorunlu') })
  } else {
    if (!input.nationalId) issues.push({ path: 'nationalId', message: __('Türkiye’deki gerçek kişide zorunlu') })
    if (input.taxNumber && !input.taxOfficeId) issues.push({ path: 'taxOfficeId', message: __('VKN girildiğinde zorunlu') })
  }
  return issues
}

/** Yalnızca potansiyel müşteri rolü: müşteri ya da tedarikçi olunca vergi kimliği zorunludur. */
export const isProspectOnly = (roles: readonly PartnerRole[]): boolean => roles.length > 0 && roles.every((r) => r === 'prospect')

/** Kural 4: IBAN, TR için 26 karakter ve mod-97; diğer ülkeler için ülke uzunluk tablosu. */
export function ibanIssue(raw: string): string | undefined {
  const iban = normalizeIban(raw)
  if (!/^[A-Z]{2}/.test(iban)) return __('ülke koduyla başlamalı (TR…)')
  if (iban.startsWith('TR') && iban.length !== 26) return __('TR IBAN 26 karakter olmalı')
  return isValidIban(iban) ? undefined : __('geçerli bir IBAN değil (kontrol hanesi tutmuyor)')
}

/** Cari kartının bilgi eksikleri (kartta uyarı; kural 5 fatura adresi). */
export function missingInfo(p: {
  hasInvoiceAddress: boolean
  email: string
  phone: string
  roles: readonly PartnerRole[]
  /** Türkiye'deki potansiyel müşterinin vergi kimliği eksik */
  taxIdMissing?: boolean
}): string[] {
  const out: string[] = []
  if (!p.hasInvoiceAddress && (p.roles.includes('customer') || p.roles.includes('supplier')))
    out.push(__('Fatura adresi yok; bu cariye fatura kesilemez.'))
  if (p.taxIdMissing) out.push(__('Vergi bilgisi eksik; siparişi onaylamadan önce tamamlayın.'))
  if (!p.email && !p.phone) out.push(__('Telefon veya e-posta girilmemiş.'))
  return out
}

// --- Mükerrer şüphesi (ayarlardaki ölçütlere göre) ---------------------------------------

const LEGAL_WORDS = new Set([
  'aş',
  'a',
  'ş',
  'ltd',
  'şti',
  'limited',
  'şirketi',
  'anonim',
  'sanayi',
  've',
  'ticaret',
  'san',
  'tic',
])

/** Unvanı karşılaştırma için sadeleştirir: büyük/küçük harf, noktalama ve şirket türü ekleri. */
export function normalizeName(name: string): string {
  return name
    .toLocaleLowerCase('tr')
    .replace(/[.,'"()&/-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !LEGAL_WORDS.has(w))
    .join(' ')
}

const digits = (v: string) => v.replace(/\D/g, '').slice(-10)

export interface DuplicateCriteria {
  readonly name: boolean
  readonly phone: boolean
  readonly email: boolean
}
interface DuplicateCandidate {
  readonly id: string
  readonly name: string
  readonly phone: string
  readonly email: string
}

function duplicateKeys(c: DuplicateCriteria): Array<[string, (r: DuplicateCandidate) => string]> {
  return [
    ...(c.name
      ? [
          [__('Aynı unvan'), (r: DuplicateCandidate) => normalizeName(r.name)] as [
            string,
            (r: DuplicateCandidate) => string,
          ],
        ]
      : []),
    ...(c.phone
      ? [
          [__('Aynı telefon'), (r: DuplicateCandidate) => (digits(r.phone).length === 10 ? digits(r.phone) : '')] as [
            string,
            (r: DuplicateCandidate) => string,
          ],
        ]
      : []),
    ...(c.email
      ? [
          [__('Aynı e-posta'), (r: DuplicateCandidate) => r.email.toLocaleLowerCase('tr')] as [
            string,
            (r: DuplicateCandidate) => string,
          ],
        ]
      : []),
  ]
}

export function duplicateGroups(
  rows: readonly DuplicateCandidate[],
  criteria: DuplicateCriteria
): Array<{ reason: string; ids: string[] }> {
  const seen = new Set<string>()
  const out: Array<{ reason: string; ids: string[] }> = []
  for (const [reason, key] of duplicateKeys(criteria)) {
    const buckets = new Map<string, string[]>()
    for (const r of rows) {
      const k = key(r)
      if (k) buckets.set(k, [...(buckets.get(k) ?? []), r.id])
    }
    for (const ids of buckets.values()) {
      const sig = [...ids].sort().join(',')
      if (ids.length > 1 && !seen.has(sig)) {
        seen.add(sig)
        out.push({ reason, ids })
      }
    }
  }
  return out
}

/** Yeni ya da değişen kartın mevcut kartlarla eşleştiği ölçütler. */
export function duplicatesOf(
  row: DuplicateCandidate,
  others: readonly DuplicateCandidate[],
  criteria: DuplicateCriteria
): Array<{ reason: string; id: string }> {
  const out: Array<{ reason: string; id: string }> = []
  for (const [reason, key] of duplicateKeys(criteria)) {
    const k = key(row)
    if (!k) continue
    for (const o of others) if (o.id !== row.id && key(o) === k) out.push({ reason, id: o.id })
  }
  return out
}
