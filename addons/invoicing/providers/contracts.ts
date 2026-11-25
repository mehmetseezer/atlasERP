import type Invoice from '../models/invoice.ts'

export type EInvoiceProfile = 'TICARIFATURA' | 'TEMELFATURA' | 'EARSIVFATURA' | 'IHRACAT'
export type EInvoiceStatus =
  'draft' | 'queued' | 'sent_to_gib' | 'approved' | 'rejected' | 'cancelled'

export interface EInvoiceSendResult {
  success: boolean
  uuid: string
  gibInvoiceNumber: string
  status: EInvoiceStatus
  statusCode?: string
  statusDescription?: string
  rawResponse?: any
  errorMessage?: string
}

export interface EInvoiceStatusResult {
  uuid: string
  gibInvoiceNumber?: string
  status: EInvoiceStatus
  gibStatusCode: string
  gibStatusDescription: string
  completedAt?: string
}

export interface EInvoiceUserLookupResult {
  vknOrTckn: string
  isEInvoiceUser: boolean
  title?: string
  defaultAlias?: string
  aliases: string[]
}

export interface EInvoiceProviderContract {
  readonly name: string

  /**
   * Send XML invoice to private integrator / GİB
   */
  sendInvoice(invoice: Invoice, xml: string): Promise<EInvoiceSendResult>

  /**
   * Check processing status of sent invoice from integrator
   */
  getInvoiceStatus(uuid: string): Promise<EInvoiceStatusResult>

  /**
   * Cancel an issued e-Arşiv / e-Fatura
   */
  cancelInvoice(uuid: string, reason: string): Promise<{ success: boolean; message: string }>

  /**
   * Lookup if recipient VKN/TCKN is registered in GİB e-Fatura mailbox directory
   */
  lookupRecipient(vknOrTckn: string): Promise<EInvoiceUserLookupResult>
}
