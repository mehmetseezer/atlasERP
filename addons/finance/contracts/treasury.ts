/** Kasa, banka hesabı, kasa/banka fişi, virman ve finans ayarları (Modül Kitapçığı finance, "Varlıklar"). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export type BankAccountTypeDto = 'current' | 'credit_card' | 'pos' | 'loan'
export type TreasuryStatusDto = 'draft' | 'posted' | 'cancelled'

export interface CashboxDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly currencyCode: string
  readonly responsibleUserId: string | null
  readonly isActive: boolean
  readonly balance: string
  readonly version: number
}

export interface CashboxInput {
  readonly code: string
  readonly name: string
  /** Varsayılan TRY; hareketi olan kasada değiştirilemez */
  readonly currencyCode?: string
  readonly responsibleUserId?: string
  readonly isActive?: boolean
}

export interface BankAccountDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly bankId: string | null
  readonly branch: string
  readonly iban: string
  readonly accountNo: string
  readonly currencyCode: string
  readonly type: BankAccountTypeDto
  readonly isActive: boolean
  /** `finance.bank-balance.read` izni yoksa null */
  readonly balance: string | null
  readonly version: number
}

export interface BankAccountInput {
  readonly code: string
  readonly name: string
  readonly bankId?: string
  readonly branch?: string
  readonly iban?: string
  readonly accountNo?: string
  readonly currencyCode?: string
  readonly type?: BankAccountTypeDto
  readonly isActive?: boolean
}

export interface MoneyMoveDto {
  readonly id: string
  readonly date: string
  readonly docType: 'payment' | 'payment_cancel' | 'entry' | 'entry_cancel' | 'instrument' | 'instrument_cancel'
  readonly docId: string
  readonly docNo: string
  readonly description: string
  readonly amountIn: string
  readonly amountOut: string
  /** Yürüyen bakiye (hesabın para birimi) */
  readonly balance: string
}

export interface AccountMovementsDto {
  readonly from: string
  readonly to: string
  readonly opening: string
  readonly closing: string
  readonly totalIn: string
  readonly totalOut: string
  readonly moves: readonly MoneyMoveDto[]
}

export type AccountDetailInput = { readonly id: string; readonly from?: string; readonly to?: string }
export type CashboxDetailDto = CashboxDto & { readonly movements: AccountMovementsDto }
/** Bakiye izni yoksa hareketler de null döner. */
export type BankAccountDetailDto = BankAccountDto & { readonly movements: AccountMovementsDto | null }

export interface CashEntryInput {
  readonly type: 'in' | 'out' | 'transfer'
  readonly date?: string
  /** Kaynak hesap: kasa ya da banka (tam olarak biri) */
  readonly cashboxId?: string
  readonly bankAccountId?: string
  /** Yalnızca virmanda: hedef hesap (tam olarak biri, aynı para birimi) */
  readonly targetCashboxId?: string
  readonly targetBankAccountId?: string
  readonly amount: string
  readonly description?: string
}

export interface CashEntryDto {
  readonly id: string
  readonly number: string
  readonly date: string
  readonly type: 'in' | 'out' | 'transfer'
  readonly status: TreasuryStatusDto
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly targetCashboxId: string | null
  readonly targetBankAccountId: string | null
  readonly accountName: string
  readonly targetName: string
  readonly currencyCode: string
  readonly rate: string
  readonly amount: string
  readonly amountLocal: string
  readonly description: string
  readonly cancelReason: string
  readonly version: number
}

export interface AccountOptionDto {
  readonly kind: 'cashbox' | 'bank'
  readonly id: string
  readonly code: string
  readonly name: string
  readonly currencyCode: string
  /** Kasada `cash`, bankada hesap türü */
  readonly type: 'cash' | BankAccountTypeDto
}

export interface TreasuryLookupsDto {
  readonly accounts: readonly AccountOptionDto[]
  readonly currencies: readonly string[]
  readonly banks: ReadonlyArray<{ readonly id: string; readonly name: string }>
  readonly users: ReadonlyArray<{ readonly id: string; readonly name: string }>
}

export interface FinanceSettingsDto {
  /** Dağıtımı verilmeyen tahsilat/ödeme kesinleşince en eski vadeden başlayarak kapatır (iş kuralı 8) */
  readonly autoReconcile: boolean
  /** Kasa eksi bakiyeye düşebilir (iş kuralı 13) */
  readonly allowNegativeCash: boolean
  /** Sevkten sonra fatura düzenleme süresi, gün (iş kuralı 4); 0 uyarıyı kapatır */
  readonly invoiceDueDays: number
  /** Alınan çek ve senetler cari riskine eklenir (iş kuralı 11) */
  readonly instrumentsInRisk: boolean
  /** Karşılıksız çekte müşterinin risk durumu "bloke" yapılır */
  readonly blockOnBounce: boolean
  /** Vadeden kaç gün önce bildirim gider; 0 kapatır */
  readonly instrumentNoticeDays: number
  /** Çek/senet bildirimlerini alan kullanıcı; boşsa evrakı kaydeden */
  readonly instrumentOwnerUserId: string | null
  /** Ekstre satırı ile defter kaydı ya da fatura vadesi arasında kabul edilen en çok gün */
  readonly bankMatchDays: number
  /** Ekstre tutarı ile fatura açık tutarı arasında öneride kabul edilen fark */
  readonly bankMatchTolerance: string
  readonly version: number
}

type Ref = { readonly id: string; readonly version: number }

/** İzin: finance.cash.read (sorumlusu başkası olan kasa için ayrıca finance.cash.read-all) */
export const ListCashboxes = defineQuery<{ readonly includeInactive?: boolean }, CashboxDto[]>(
  'finance.list-cashboxes.v1'
)
export const GetCashbox = defineQuery<AccountDetailInput, CashboxDetailDto>('finance.get-cashbox.v1')
/** İzin: finance.cash.manage */
export const CreateCashbox = defineCommand<CashboxInput, CashboxDto>('finance.create-cashbox.v1')
export const UpdateCashbox = defineCommand<CashboxInput & Ref, CashboxDto>('finance.update-cashbox.v1')

/** İzin: finance.bank.read */
export const ListBankAccounts = defineQuery<{ readonly includeInactive?: boolean }, BankAccountDto[]>(
  'finance.list-bank-accounts.v1'
)
export const GetBankAccount = defineQuery<AccountDetailInput, BankAccountDetailDto>('finance.get-bank-account.v1')
/** İzin: finance.bank.manage */
export const CreateBankAccount = defineCommand<BankAccountInput, BankAccountDto>('finance.create-bank-account.v1')
export const UpdateBankAccount = defineCommand<BankAccountInput & Ref, BankAccountDto>('finance.update-bank-account.v1')

/** Dokunulan her hesap için kasada finance.cash.*, bankada finance.bank.* izni aranır. */
export const ListCashEntries = defineQuery<{ readonly type?: 'in' | 'out' | 'transfer' }, CashEntryDto[]>(
  'finance.list-cash-entries.v1'
)
/** İzinler `ListCashEntries` gibi. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCashEntries = defineQuery<{ readonly type?: 'in' | 'out' | 'transfer'; readonly grid: PageRequest }, PageResult<CashEntryDto>>(
  'finance.page-cash-entries.v1'
)
export const GetCashEntry = defineQuery<{ readonly id: string }, CashEntryDto>('finance.get-cash-entry.v1')
export const CreateCashEntry = defineCommand<CashEntryInput, CashEntryDto>('finance.create-cash-entry.v1')
export const UpdateCashEntry = defineCommand<CashEntryInput & Ref, CashEntryDto>('finance.update-cash-entry.v1')
export const PostCashEntry = defineCommand<Ref, CashEntryDto>('finance.post-cash-entry.v1')
export const CancelCashEntry = defineCommand<Ref & { readonly reason: string }, CashEntryDto>(
  'finance.cancel-cash-entry.v1'
)
export const DeleteCashEntry = defineCommand<{ readonly id: string }, void>('finance.delete-cash-entry.v1')

/** İzin: finance.workspace.read */
export const GetTreasuryLookups = defineQuery<Record<string, never>, TreasuryLookupsDto>(
  'finance.get-treasury-lookups.v1'
)

/** İzin: finance.settings.manage */
export const GetFinanceSettings = defineQuery<Record<string, never>, FinanceSettingsDto>('finance.get-settings.v1')
export const UpdateFinanceSettings = defineCommand<
  {
    readonly autoReconcile?: boolean
    readonly allowNegativeCash?: boolean
    readonly invoiceDueDays?: number
    readonly instrumentsInRisk?: boolean
    readonly blockOnBounce?: boolean
    readonly instrumentNoticeDays?: number
    /** Boş metin seçimi kaldırır */
    readonly instrumentOwnerUserId?: string
    readonly bankMatchDays?: number
    readonly bankMatchTolerance?: string
    readonly version: number
  },
  FinanceSettingsDto
>('finance.update-settings.v1')
