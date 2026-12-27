/** Kasa ve banka hesabı seçimi: tek listede `cashbox:<id>` / `bank:<id>` değeriyle taşınır. */
import { translated } from '@atlas/kernel'
import type { AccountOptionDto } from '../../contracts/index.ts'

export const STATUS: Record<string, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  posted: { text: 'Kesinleşti', variant: 'info' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})
export const ACCOUNT_TYPE: Record<string, string> = translated({
  cash: 'Kasa',
  current: 'Vadesiz hesap',
  credit_card: 'Kredi kartı',
  pos: 'POS hesabı',
  loan: 'Kredi hesabı',
})

export const accountOptions = (accounts: readonly AccountOptionDto[]) =>
  accounts.map((a) => ({
    value: `${a.kind}:${a.id}`,
    label: `${a.name} (${a.currencyCode})`,
    sublabel: `${ACCOUNT_TYPE[a.type] ?? a.type} · ${a.code}`,
  }))

export function accountInput(value: string): { cashboxId?: string; bankAccountId?: string } {
  const [kind, id] = value.split(':')
  if (!id) return {}
  return kind === 'cashbox' ? { cashboxId: id } : kind === 'bank' ? { bankAccountId: id } : {}
}

export const accountValue = (r: { cashboxId: string | null; bankAccountId: string | null }) =>
  r.cashboxId ? `cashbox:${r.cashboxId}` : r.bankAccountId ? `bank:${r.bankAccountId}` : ''
