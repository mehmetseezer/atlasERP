/** Kasa ve banka hesabı seçimi: tek listede `cashbox:<id>` / `bank:<id>` değeriyle taşınır. */
import { __, translated } from '@atlas/kernel'
import { CashPurposeOptions, type AccountOptionDto } from '../../contracts/index.ts'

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

/** Kasa ve banka fişinin karşılığı; yön verilmezse hepsi */
export const purposeOptions = (direction?: 'in' | 'out') =>
  CashPurposeOptions.filter((o) => !direction || (o.directions as readonly string[]).includes(direction)).map(({ value, label }) => ({ value, label }))
export const purposeLabel = (purpose: string): string => CashPurposeOptions.find((o) => o.value === purpose)?.label ?? ''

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

/** Faturayı açan belgenin adı; finance kaynak modülü tanımaz, yalnızca türünü bilir. */
const SOURCE: Record<string, string> = translated({
  'sales.order': 'Satış siparişi',
  'sales.return': 'Satış iadesi',
  'purchase.order': 'Satın alma siparişi',
  'purchase.return': 'Satın alma iadesi',
  'purchase.subcontract': 'Fason sipariş',
  'project.project': 'Proje',
  'project.milestone': 'Proje aşaması',
  'helpdesk.ticket': 'Destek kaydı',
  'maintenance.work-order': 'Bakım iş emri',
  'manufacturing.subcontract': 'Fason iş',
  'pos.receipt': 'Mağaza satışı',
  'pos.shift': 'Kasa vardiyası',
  'fleet.fuel-log': 'Yakıt kaydı',
  'fleet.service': 'Araç servisi',
  'logistics.order': 'Nakliye siparişi',
  'logistics.trip': 'Nakliye seferi',
  'assets.disposal': 'Sabit kıymet çıkışı',
})
export const sourceLabel = (type: string): string => SOURCE[type] ?? __('Bağlı belge')

/** Ürünsüz alış satırının muhasebedeki yeri; seçilmezse ürünlü satır mal, ürünsüz satır hizmettir. */
export const costKindOptions = () => [
  { value: 'service', label: __('Hizmet') },
  { value: 'expense', label: __('Gider') },
  { value: 'service_cost', label: __('Hizmet üretim maliyeti (taşıttırılan yük, taşeron)') },
  { value: 'landed', label: __('Mal maliyetine dağıtılacak (navlun, gümrük, sigorta)') },
]
