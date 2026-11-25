import type Invoice from '../models/invoice.ts'
import type {
  EInvoiceProviderContract,
  EInvoiceSendResult,
  EInvoiceStatusResult,
  EInvoiceUserLookupResult,
} from './contracts.ts'

export class MockEInvoiceProvider implements EInvoiceProviderContract {
  readonly name = 'mock'
  private sentInvoices = new Map<
    string,
    { invoice: Invoice; xml: string; result: EInvoiceSendResult }
  >()
  private mockRegisteredVkn = new Set(['1234567890', '9876543210', '1111222233'])

  async sendInvoice(invoice: Invoice, xml: string): Promise<EInvoiceSendResult> {
    const isEInvoice = invoice.profileId !== 'EARSIVFATURA'
    const prefix = isEInvoice ? 'GIB' : 'EAR'
    const year = new Date().getFullYear()
    const uniqueSuffix = `${String(invoice.id).padStart(5, '0')}${String(Date.now() % 10000).padStart(4, '0')}`
    const gibInvoiceNumber = `${prefix}${year}${uniqueSuffix}`

    const result: EInvoiceSendResult = {
      success: true,
      uuid: invoice.uuid || `ETTN-${Date.now()}`,
      gibInvoiceNumber,
      status: 'sent_to_gib',
      statusCode: '1200',
      statusDescription: "Zarf başarıyla GİB'e iletildi, alıcı onayı bekleniyor.",
      rawResponse: {
        envelopeId: `ENV-${Date.now()}`,
        receivedAt: new Date().toISOString(),
      },
    }

    this.sentInvoices.set(result.uuid, { invoice, xml, result })
    return result
  }

  async getInvoiceStatus(uuid: string): Promise<EInvoiceStatusResult> {
    const entry = this.sentInvoices.get(uuid)
    if (!entry) {
      return {
        uuid,
        status: 'approved',
        gibStatusCode: '1300',
        gibStatusDescription: 'Başarıyla tamamlandı (GİB Onaylandı)',
        completedAt: new Date().toISOString(),
      }
    }

    return {
      uuid,
      gibInvoiceNumber: entry.result.gibInvoiceNumber,
      status: 'approved',
      gibStatusCode: '1300',
      gibStatusDescription: 'Başarıyla tamamlandı (GİB Onaylandı)',
      completedAt: new Date().toISOString(),
    }
  }

  async cancelInvoice(
    uuid: string,
    reason: string
  ): Promise<{ success: boolean; message: string }> {
    const entry = this.sentInvoices.get(uuid)
    if (entry) {
      entry.result.status = 'cancelled'
    }
    return {
      success: true,
      message: `'${uuid}' faturası iptal edildi. Sebep: ${reason}`,
    }
  }

  async lookupRecipient(vknOrTckn: string): Promise<EInvoiceUserLookupResult> {
    const cleanVkn = vknOrTckn.replace(/\D/g, '')
    const isEInvoiceUser = this.mockRegisteredVkn.has(cleanVkn)

    if (isEInvoiceUser) {
      return {
        vknOrTckn: cleanVkn,
        isEInvoiceUser: true,
        title: `Mükellef ${cleanVkn} A.Ş.`,
        defaultAlias: 'urn:mail:defaultpk@gib.gov.tr',
        aliases: ['urn:mail:defaultpk@gib.gov.tr', 'urn:mail:muhasebe@gib.gov.tr'],
      }
    }

    return {
      vknOrTckn: cleanVkn,
      isEInvoiceUser: false,
      aliases: [],
    }
  }

  registerTestVkn(vkn: string): void {
    this.mockRegisteredVkn.add(vkn)
  }
}

export const mockEInvoiceProvider = new MockEInvoiceProvider()
