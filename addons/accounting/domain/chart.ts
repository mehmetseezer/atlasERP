/** Tek Düzen Hesap Planı kuralları: seviye, tür, normal bakiye ve cari zorunluluğu. */
import { __ } from '@atlas/kernel'
import { CHART } from './chart-data.ts'

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense' | 'cost' | 'memo'
export type Balance = 'debit' | 'credit'
export type CostSet = '7A' | '7B'

export interface TemplateAccount {
  readonly code: string
  readonly name: string
  readonly parentCode: string | null
  readonly level: number
  readonly type: AccountType
  readonly normalBalance: Balance
  readonly isPostable: boolean
  readonly requiresPartner: boolean
}

/** Sınıf (1), grup (10), ana hesap (100), alt hesap (100.01, 100.01.0001). */
export const ACCOUNT_CODE = /^(?:\d{2}|\d{3}(?:\.\d{1,6}){0,4})$/
export const levelOf = (code: string): number => (code.includes('.') ? 2 + code.split('.').length : code.length)
export function parentCodeOf(code: string): string | null {
  if (code.includes('.')) return code.slice(0, code.lastIndexOf('.'))
  return code.length > 1 ? code.slice(0, -1) : null
}

/** Cari alt kaydı isteyen ana hesaplar (iş kuralı 2). Şirket hesap kartından değiştirebilir. */
const PARTNER_ACCOUNTS = new Set(['120', '121', '136', '159', '220', '221', '236', '320', '321', '336', '340', '420', '421', '436'])
const GROUP_6: Record<string, AccountType> = { 60: 'income', 64: 'income', 67: 'income', 69: 'income' }
/** Alacak bakiyesi veren 7. sınıf hesapları: yansıtma hesapları. */
const REFLECTION = /^(?:7[0-8]1|798)$/
/** Tebliğ listesinde adında "(-)" olmayan ama grubunun tersine çalışan hesap. */
const LOSSES = new Set(['58', '580'])

export function accountType(code: string): AccountType {
  switch (code[0]) {
    case '1':
    case '2':
      return 'asset'
    case '3':
    case '4':
      return 'liability'
    case '5':
      return 'equity'
    case '6':
      return code === '691' ? 'expense' : (GROUP_6[code.slice(0, 2)] ?? (code === '6' ? 'income' : 'expense'))
    case '7':
      return 'cost'
    default:
      return 'memo'
  }
}

function normalBalance(code: string, name: string): Balance {
  const type = accountType(code)
  if (type === 'income') return 'credit'
  if (type === 'expense' || type === 'memo') return 'debit'
  if (type === 'cost') return REFLECTION.test(code) ? 'credit' : 'debit'
  const contra = name.endsWith('(-)') || LOSSES.has(code)
  return (type === 'asset') !== contra ? 'debit' : 'credit'
}

/** Kurulumda yüklenen hesap planı, üst hesap önce gelecek sırada. */
export function chartTemplate(): TemplateAccount[] {
  return [...CHART]
    .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
    .map(([code, name]) => ({
      code,
      name,
      parentCode: parentCodeOf(code),
      level: levelOf(code),
      type: accountType(code),
      normalBalance: normalBalance(code, name),
      isPostable: code.length === 3,
      requiresPartner: PARTNER_ACCOUNTS.has(code),
    }))
}

/** İş kuralı 11: 7/A yılında 79x, 7/B yılında 70x–78x hesaplarına kayıt yapılmaz. */
export function costSetIssue(code: string, set: CostSet): string | undefined {
  if (!code.startsWith('7')) return undefined
  const isB = code.startsWith('79')
  if (set === '7A' && isB) return __('mali yıl 7/A seçeneğinde; 79 grubu kullanılamaz')
  if (set === '7B' && !isB) return __('mali yıl 7/B seçeneğinde; yalnızca 79 grubu kullanılabilir')
  return undefined
}
