/** Çek, senet ve bordro sözleşmeleri (Modül Kitapçığı finance, "Çek/senet" ve iş kuralı 10; ADR-0021). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { SettlementDto } from './ledger.ts'
import type { TreasuryStatusDto } from './treasury.ts'

export type InstrumentKindDto = 'cheque' | 'note'
/** `received`: alınan, `issued`: verilen */
export type InstrumentDirectionDto = 'received' | 'issued'
export type InstrumentStateDto =
  | 'draft'
  | 'portfolio'
  | 'bank_collection'
  | 'bank_guarantee'
  | 'endorsed'
  | 'issued'
  | 'paid'
  | 'bounced'
  | 'returned'
  | 'cancelled'
export type InstrumentSlipTypeDto =
  | 'receive'
  | 'issue'
  | 'endorse'
  | 'to_collection'
  | 'to_guarantee'
  /** Alınanda tahsil, verilende ödeme */
  | 'collected'
  | 'bounced'
  | 'return'
  /** Bankadan, cirodan ya da karşılıksızdan portföye geri alma */
  | 'to_portfolio'

export interface InstrumentInput {
  readonly serialNo: string
  readonly dueDate: string
  readonly amount: string
  /** Alınan evrakta keşideci (senette borçlu); boşsa bordronun carisi */
  readonly drawerName?: string
  /** VKN ya da TCKN */
  readonly drawerTaxNo?: string
  /** Alınan çekte zorunlu; verilen çekte keşide edilen hesaptan gelir */
  readonly bankId?: string
  readonly branch?: string
  readonly accountNo?: string
  readonly issuePlace?: string
  /** Karekodlu çekte okunan içerik */
  readonly qrData?: string
  readonly notes?: string
}

export interface InstrumentDto {
  readonly id: string
  readonly kind: InstrumentKindDto
  readonly direction: InstrumentDirectionDto
  readonly state: InstrumentStateDto
  /** Son hareketin tarihi */
  readonly stateDate: string
  readonly serialNo: string
  readonly drawerName: string
  readonly bankId: string | null
  readonly bankName: string
  readonly branch: string
  readonly dueDate: string
  readonly issuePlace: string
  readonly currencyCode: string
  readonly amount: string
  readonly rate: string
  readonly amountLocal: string
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  readonly endorsedToPartnerId: string | null
  readonly endorsedToName: string
  readonly bankAccountId: string | null
  readonly bankAccountName: string
  readonly notes: string
  readonly version: number
}

export interface InstrumentMoveDto {
  readonly id: string
  readonly date: string
  readonly fromState: InstrumentStateDto
  readonly toState: InstrumentStateDto
  readonly slipId: string
  readonly slipNo: string
  readonly slipType: InstrumentSlipTypeDto
  readonly partnerName: string
  readonly accountName: string
  readonly cancelled: boolean
}

export interface InstrumentDetailDto extends InstrumentDto {
  /** Şifreli saklanır; listede ve olayda yer almaz (ADR-0017) */
  readonly drawerTaxNo: string
  readonly accountNo: string
  readonly qrData: string
  readonly moves: readonly InstrumentMoveDto[]
  /** Bu durumda yapılabilecek bordro işlemleri */
  readonly nextSlips: readonly InstrumentSlipTypeDto[]
}

export interface InstrumentFilter {
  readonly direction: InstrumentDirectionDto
  readonly state?: InstrumentStateDto
  readonly partnerId?: string
  /** true: vadesi geçtiği hâlde elimizde duran ya da ödenmemiş evrak */
  readonly overdue?: boolean
}

export interface InstrumentSlipInput {
  /** Boşsa bugün */
  readonly date?: string
  /** Alış, veriş, ciro ve iadede zorunlu */
  readonly partnerId?: string
  /** Tahsil ve ödemede kasa ya da banka; tahsile/teminata vermede ve çek verişte banka */
  readonly cashboxId?: string
  readonly bankAccountId?: string
  /** Hesap verilen bordroda hesabın para birimi geçerlidir; varsayılan TRY */
  readonly currencyCode?: string
  readonly notes?: string
}

export type CreateInstrumentSlipInput = InstrumentSlipInput & {
  readonly direction: InstrumentDirectionDto
  readonly kind: InstrumentKindDto
  readonly type: InstrumentSlipTypeDto
  /** Alış ve veriş bordrosunda yeni evraklar */
  readonly instruments?: readonly InstrumentInput[]
  /** Öbür bordrolarda kayıtlı evraklar */
  readonly instrumentIds?: readonly string[]
}

export interface InstrumentSlipDto {
  readonly id: string
  readonly number: string
  readonly direction: InstrumentDirectionDto
  readonly kind: InstrumentKindDto
  readonly type: InstrumentSlipTypeDto
  readonly status: TreasuryStatusDto
  readonly date: string
  readonly partnerId: string | null
  readonly partnerName: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly accountName: string
  readonly currencyCode: string
  readonly count: number
  readonly total: string
  readonly notes: string
  readonly cancelReason: string
  readonly version: number
}

export interface InstrumentSlipDetailDto extends InstrumentSlipDto {
  readonly instruments: readonly InstrumentDto[]
  /** Taslakta bordroya eklenebilecek kayıtlı evraklar, vadesi yakın olan önce (alış ve verişte boş) */
  readonly candidates: readonly InstrumentDto[]
  readonly settlements: readonly SettlementDto[]
}

export interface InstrumentSlipFilter {
  readonly direction?: InstrumentDirectionDto
  readonly status?: TreasuryStatusDto
}

export interface InstrumentTotalDto {
  readonly count: number
  /** Yerel para */
  readonly amount: string
}
export interface InstrumentMaturityDto {
  readonly asOf: string
  /** Durumuna göre evrak; kapanan (ödenen, iade, iptal) evrak yoktur */
  readonly states: ReadonlyArray<
    InstrumentTotalDto & { readonly direction: InstrumentDirectionDto; readonly state: InstrumentStateDto }
  >
  /** Tahsil edilecek ve ödenecek evrakın vade dağılımı */
  readonly buckets: ReadonlyArray<{
    readonly key: 'overdue' | 'd7' | 'd30' | 'd60' | 'd90' | 'later'
    readonly receivable: InstrumentTotalDto
    readonly payable: InstrumentTotalDto
  }>
}

type Ref = { readonly id: string; readonly version: number }

/** İzin: finance.instrument.read (sorguların hepsi) */
export const PageInstruments = defineQuery<
  InstrumentFilter & { readonly grid: PageRequest },
  PageResult<InstrumentDto>
>('finance.page-instruments.v1')
export const GetInstrument = defineQuery<{ readonly id: string }, InstrumentDetailDto>('finance.get-instrument.v1')
export const ExportInstruments = defineQuery<
  InstrumentFilter,
  { readonly columns: Array<{ key: string; label: string }>; readonly rows: Array<Record<string, string>> }
>('finance.export-instruments.v1')
/** Portföy ve vade raporu; `asOf` bugündür. */
export const GetInstrumentMaturity = defineQuery<Record<string, never>, InstrumentMaturityDto>(
  'finance.get-instrument-maturity.v1'
)
export const PageInstrumentSlips = defineQuery<
  InstrumentSlipFilter & { readonly grid: PageRequest },
  PageResult<InstrumentSlipDto>
>('finance.page-instrument-slips.v1')
export const GetInstrumentSlip = defineQuery<{ readonly id: string }, InstrumentSlipDetailDto>(
  'finance.get-instrument-slip.v1'
)
/** Bordroda seçilebilecek cariler */
export const ListInstrumentPartners = defineQuery<
  Record<string, never>,
  ReadonlyArray<{ readonly id: string; readonly code: string; readonly name: string }>
>('finance.list-instrument-partners.v1')

/** İzin: finance.instrument.manage (komutların hepsi) */
export const CreateInstrumentSlip = defineCommand<CreateInstrumentSlipInput, InstrumentSlipDetailDto>(
  'finance.create-instrument-slip.v1'
)
/** Yön, tür ve işlem sonradan değişmez. */
export const UpdateInstrumentSlip = defineCommand<InstrumentSlipInput & Ref, InstrumentSlipDetailDto>(
  'finance.update-instrument-slip.v1'
)
/** Alış/veriş bordrosuna evrak ekler; `instrumentId` verilirse o satırı değiştirir. */
export const SaveSlipInstrument = defineCommand<
  Ref & { readonly instrumentId?: string; readonly instrument: InstrumentInput },
  InstrumentSlipDetailDto
>('finance.save-slip-instrument.v1')
export const RemoveSlipInstrument = defineCommand<Ref & { readonly instrumentId: string }, InstrumentSlipDetailDto>(
  'finance.remove-slip-instrument.v1'
)
/** Öbür bordroların evrak seçimi; liste bütünüyle değişir. */
export const SetSlipInstruments = defineCommand<
  Ref & { readonly instrumentIds: readonly string[] },
  InstrumentSlipDetailDto
>('finance.set-slip-instruments.v1')
export const DeleteInstrumentSlip = defineCommand<{ readonly id: string }, void>('finance.delete-instrument-slip.v1')
export const PostInstrumentSlip = defineCommand<Ref, InstrumentSlipDetailDto>('finance.post-instrument-slip.v1')
/** Yalnızca evrakların son hareketi olan bordro iptal edilir. */
export const CancelInstrumentSlip = defineCommand<Ref & { readonly reason: string }, InstrumentSlipDetailDto>(
  'finance.cancel-instrument-slip.v1'
)
