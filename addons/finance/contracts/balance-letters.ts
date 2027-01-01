/** Cari mutabakat mektubu: verilen gündeki bakiye carilere bildirilir, yanıtları izlenir. */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type BalanceLetterStatus = 'open' | 'agreed' | 'disputed' | 'cancelled'
export interface CurrencyBalanceDto {
  readonly currencyCode: string
  readonly balance: string
}
export interface BalanceCandidateDto {
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  /** TL: pozitifse cari borçlu, negatifse alacaklı */
  readonly balance: string
  readonly currencies: readonly CurrencyBalanceDto[]
  /** Aynı gün için iptal edilmemiş mektup */
  readonly letterNo: string
}
export interface BalanceLetterDto {
  readonly id: string
  readonly number: string
  readonly partnerId: string
  readonly partnerName: string
  readonly date: string
  readonly balance: string
  readonly currencies: readonly CurrencyBalanceDto[]
  readonly status: BalanceLetterStatus
  readonly answerDate: string
  readonly answerBalance: string
  readonly answerNote: string
  readonly version: number
}
export interface BalanceLetterDetailDto extends BalanceLetterDto {
  readonly partnerEmail: string
  readonly partnerTaxNumber: string
  /** Mektup gününden sonra geriye dönük kayıt girildiyse bugünkü hesapla farklı bakiye; değişmediyse boş */
  readonly currentBalance: string
  readonly company: { readonly name: string; readonly address: string; readonly taxNumber: string; readonly taxOffice: string; readonly phone: string; readonly email: string; readonly logoUrl: string }
}

/** İzin (sorgular): finance.ledger.read; komutlar: finance.balance-letter.manage */
export const ListBalanceCandidates = defineQuery<{ readonly date: string }, BalanceCandidateDto[]>('finance.list-balance-candidates.v1')
export const ListBalanceLetters = defineQuery<{ readonly status?: BalanceLetterStatus }, BalanceLetterDto[]>('finance.list-balance-letters.v1')
export const GetBalanceLetter = defineQuery<{ readonly id: string }, BalanceLetterDetailDto>('finance.get-balance-letter.v1')
/** Seçilen carilerin o günkü bakiyesini dondurur; aynı güne açık mektubu olan cari atlanır. */
export const CreateBalanceLetters = defineCommand<
  { readonly date: string; readonly partnerIds: readonly string[] },
  { readonly created: number; readonly skipped: number }
>('finance.create-balance-letters.v1')
/** Carinin yanıtı ya da mektubun iptali; `open` yanıtı geri alır. */
export const AnswerBalanceLetter = defineCommand<
  { readonly id: string; readonly version: number; readonly status: BalanceLetterStatus; readonly answerBalance?: string; readonly note?: string },
  BalanceLetterDto
>('finance.answer-balance-letter.v1')
