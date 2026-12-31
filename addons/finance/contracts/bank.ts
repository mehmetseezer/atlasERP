/** Banka ekstresi, satır eşleştirme ve eşleştirme kuralları (Modül Kitapçığı finance, iş kuralı 12). */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { CashPurpose } from './treasury.ts'

export type StatementFormatDto = 'csv' | 'mt940' | 'camt053'
export type StatementStatusDto = 'imported' | 'reconciling' | 'done'
export type BankLineStatusDto = 'unmatched' | 'suggested' | 'matched' | 'ignored'

export interface BankStatementDto {
  readonly id: string
  readonly bankAccountId: string
  readonly accountName: string
  readonly currencyCode: string
  readonly format: StatementFormatDto
  readonly fileName: string
  readonly periodFrom: string
  readonly periodTo: string
  readonly status: StatementStatusDto
  readonly lineCount: number
  /** Eşleşmemiş ve öneri bekleyen satır sayısı */
  readonly openCount: number
  readonly version: number
}

/** Satırın karşılığı: defterdeki hareket, yeni tahsilat/ödeme, kendi hesabına virman ya da masraf/gelir fişi */
export type BankMatchTarget =
  | { readonly kind: 'move'; readonly moveId: string }
  /** Yön satırın işaretindendir; fatura verilmezse otomatik kapatma ayarı geçerlidir */
  | { readonly kind: 'payment'; readonly partnerId: string; readonly invoiceId?: string }
  | { readonly kind: 'transfer'; readonly accountId: string }
  | { readonly kind: 'entry'; readonly description?: string; readonly purpose?: CashPurpose }
  | { readonly kind: 'ignore' }

export interface BankSuggestionDto {
  readonly target: BankMatchTarget
  readonly by: 'reference' | 'iban' | 'rule' | 'amount'
  /** Önerilen belge ya da cari; ör. "TH-2026-000001" ya da "Nordwind GmbH · SF-2026-000004" */
  readonly label: string
}

export interface BankLineDto {
  readonly id: string
  readonly date: string
  readonly valueDate: string
  /** İşaretli: giriş pozitif, çıkış negatif */
  readonly amount: string
  readonly description: string
  /** Yalnızca son haneleri açık */
  readonly counterpartyIban: string
  readonly counterpartyName: string
  readonly reference: string
  readonly status: BankLineStatusDto
  readonly suggestion: BankSuggestionDto | null
  readonly matched: { readonly docType: 'payment' | 'entry' | 'instrument'; readonly docId: string; readonly docNo: string; readonly direction: 'in' | 'out' } | null
  readonly version: number
}

export interface BankStatementDetailDto extends BankStatementDto {
  /** Bakiyeler `finance.bank-balance.read` izni yoksa null, dosyada yoksa boştur */
  readonly openingBalance: string | null
  readonly closingBalance: string | null
  /** Dönem sonunda hesabın defter bakiyesi */
  readonly bookBalance: string | null
  readonly lines: readonly BankLineDto[]
}

export interface BankStatementImportResult {
  readonly id: string
  readonly added: number
  /** Önceki yüklemede bulunan satırlar */
  readonly skipped: number
  readonly suggested: number
}

export interface BankLineCandidatesDto {
  readonly line: BankLineDto
  readonly statementId: string
  /** Aynı tutarlı, başka satırla eşleşmemiş defter hareketleri */
  readonly moves: ReadonlyArray<{ readonly id: string; readonly date: string; readonly docNo: string; readonly description: string }>
  /** Aynı yön ve para biriminde açık faturalar */
  readonly invoices: ReadonlyArray<{ readonly id: string; readonly partnerId: string; readonly number: string; readonly partnerName: string; readonly dueDate: string; readonly residual: string }>
  readonly partners: ReadonlyArray<{ readonly id: string; readonly code: string; readonly name: string }>
  /** Virman yapılabilecek kendi hesapları (aynı para birimi) */
  readonly accounts: ReadonlyArray<{ readonly id: string; readonly name: string }>
}

export interface BankRuleInput {
  readonly field: 'description' | 'name' | 'reference' | 'iban'
  /** Alanın içinde aranan metin; büyük/küçük harf ayrılmaz */
  readonly pattern: string
  readonly direction?: 'any' | 'in' | 'out'
  readonly action: 'partner' | 'entry' | 'ignore'
  readonly partnerId?: string
  /** `entry` önerisinde açılacak fişin karşılığı */
  readonly purpose?: CashPurpose
  /** Küçük olan önce denenir */
  readonly priority?: number
  readonly isActive?: boolean
}
export interface BankRuleDto extends Required<Omit<BankRuleInput, 'purpose'>> {
  readonly id: string
  readonly purpose: CashPurpose | ''
  readonly partnerName: string
  readonly version: number
}

type Ref = { readonly id: string; readonly version: number }

/** İzin (bu dosyadakilerin tümü): finance.bank.reconcile */
export const ListBankStatements = defineQuery<{ readonly bankAccountId?: string }, BankStatementDto[]>('finance.list-bank-statements.v1')
export const GetBankStatement = defineQuery<{ readonly id: string }, BankStatementDetailDto>('finance.get-bank-statement.v1')
export const GetBankLineCandidates = defineQuery<{ readonly lineId: string }, BankLineCandidatesDto>('finance.get-bank-line-candidates.v1')
/** Eşleşmesi beklenen satır sayısı (çalışma alanı) */
export const CountOpenBankLines = defineQuery<Record<string, never>, number>('finance.count-open-bank-lines.v1')

/** Dosya metnini okur, satırları kaydeder ve öneri üretir; muhasebe ya da cari kaydı açmaz. */
export const ImportBankStatement = defineCommand<
  { readonly bankAccountId: string; readonly fileName: string; readonly content: string },
  BankStatementImportResult
>('finance.import-bank-statement.v1')
/** Eşleşmemiş satırların önerilerini yeniden hesaplar. */
export const RefreshBankSuggestions = defineCommand<{ readonly id: string }, { readonly suggested: number }>('finance.refresh-bank-suggestions.v1')
/** Eşleşmiş satırı olmayan ekstreyi siler. */
export const DeleteBankStatement = defineCommand<Ref, void>('finance.delete-bank-statement.v1')
/**
 * Satırın karşılığını onaylar; gerekiyorsa tahsilat, ödeme ya da fişi satırın tarihi ve tutarıyla açıp kesinleştirir.
 * Yeni kayıt için ayrıca finance.payment.post ya da finance.bank.manage izni aranır.
 */
export const MatchBankLine = defineCommand<Ref & { readonly target: BankMatchTarget }, BankLineDto>('finance.match-bank-line.v1')
/** Eşleşmeyi ya da yok saymayı kaldırır; açılmış tahsilat, ödeme ve fişe dokunmaz. */
export const UnmatchBankLine = defineCommand<Ref, BankLineDto>('finance.unmatch-bank-line.v1')

/** Kurallar ve kural formunda seçilebilecek cariler */
export const ListBankRules = defineQuery<
  Record<string, never>,
  { readonly rules: readonly BankRuleDto[]; readonly partners: BankLineCandidatesDto['partners'] }
>('finance.list-bank-rules.v1')
export const CreateBankRule = defineCommand<BankRuleInput, BankRuleDto>('finance.create-bank-rule.v1')
export const UpdateBankRule = defineCommand<BankRuleInput & Ref, BankRuleDto>('finance.update-bank-rule.v1')
export const DeleteBankRule = defineCommand<{ readonly id: string }, void>('finance.delete-bank-rule.v1')
