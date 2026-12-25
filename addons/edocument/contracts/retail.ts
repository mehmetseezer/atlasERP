/** Perakende e-Arşiv sözleşmeleri: finans faturası olmadan, satış anında düzenlenen fatura (Modül Kitapçığı edocument). */
import { defineCommand } from '@atlas/sdk'
import type { DocumentSourceDto, EDocumentDto } from './documents.ts'

export interface RetailBuyerInput {
  /** VKN (10 hane) ya da TCKN (11 hane) */
  readonly taxId: string
  /** Unvan ya da ad soyad */
  readonly name: string
  readonly taxOffice?: string
  readonly street: string
  readonly district: string
  readonly city: string
  readonly email?: string
}

export interface RetailLineInput {
  readonly code: string
  readonly name: string
  readonly qty: string
  readonly uomCode: string
  /** KDV hariç birim fiyat (ölçek 4) */
  readonly unitPrice: string
  /** İskonto yüzdesi */
  readonly discountRate?: string
  /** KDV hariç iskonto tutarı */
  readonly discount?: string
  /** İskonto sonrası matrah */
  readonly net: string
  /** KDV oranı "1/5" */
  readonly taxRate: string
  readonly taxAmount: string
}

export interface RetailEArchiveInput {
  /** Satış fişi, ör. `{ module: 'pos', type: 'receipt', id }`; aynı kaynakla ikinci çağrı ilk belgeyi döner */
  readonly source: DocumentSourceDto
  /** Satışın carisi: müşteri seçilmediyse mağazanın perakende carisi */
  readonly partnerId: string
  readonly issueDate: string
  /** Boşsa nihai tüketici */
  readonly buyer?: RetailBuyerInput
  readonly lines: readonly RetailLineInput[]
  readonly notes?: string
}

/**
 * Perakende satışa e-Arşiv fatura düzenler: numara ve ETTN çağıranın transaction'ında verilir, gönderim arka plandadır.
 * Alıcı e-Fatura kullanıcısıysa reddedilir. İzin: edocument.retail.issue
 */
export const IssueRetailEArchive = defineCommand<RetailEArchiveInput, EDocumentDto>('edocument.issue-retail-earchive.v1')
/** İptal edilen perakende satışın belgesini kapatır; belgesi yoksa bir şey yapmaz. İzin: edocument.retail.issue */
export const CancelRetailEArchive = defineCommand<{ readonly source: DocumentSourceDto; readonly reason: string }, void>(
  'edocument.cancel-retail-earchive.v1'
)
