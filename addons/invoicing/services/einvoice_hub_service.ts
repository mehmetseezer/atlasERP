import Invoice from '../models/invoice.ts'
import { ublTrService } from './ubl_tr_service.ts'
import type {
  EInvoiceProviderContract,
  EInvoiceProfile,
  EInvoiceSendResult,
  EInvoiceStatusResult,
  EInvoiceUserLookupResult,
} from '../providers/contracts.ts'
import { mockEInvoiceProvider } from '../providers/mock_provider.ts'
import { RestIntegratorProvider } from '../providers/rest_integrator_provider.ts'
import { IntegratorNotConfiguredError } from '../errors.ts'

export class EInvoiceHubService {
  private providers = new Map<string, EInvoiceProviderContract>()
  private defaultProviderName = 'mock'

  constructor() {
    this.registerProvider(mockEInvoiceProvider)
    this.registerProvider(new RestIntegratorProvider())
  }

  /**
   * Register an e-invoice provider adapter
   */
  registerProvider(provider: EInvoiceProviderContract): void {
    this.providers.set(provider.name, provider)
  }

  /**
   * Get provider by name or fallback to default
   */
  getProvider(name = this.defaultProviderName): EInvoiceProviderContract {
    if (name === 'mock' && process.env.NODE_ENV === 'production') {
      throw new IntegratorNotConfiguredError(
        'mock',
        'Mock entegratör üretim ortamında kullanılamaz'
      )
    }

    const provider = this.providers.get(name)
    if (!provider) {
      throw new Error(`e-Dönüşüm sağlayıcısı bulunamadı: '${name}'`)
    }
    return provider
  }

  /**
   * Set default provider (e.g. 'rest_integrator', 'mock')
   */
  setDefaultProvider(name: string): void {
    if (!this.providers.has(name)) {
      throw new Error(`Kayıtlı olmayan sağlayıcı: '${name}'`)
    }
    this.defaultProviderName = name
  }

  /**
   * Automatically determine whether recipient should receive e-Fatura or e-Arşiv
   */
  async determineProfile(
    vknOrTckn: string,
    providerName = this.defaultProviderName
  ): Promise<{ profile: EInvoiceProfile; lookup: EInvoiceUserLookupResult }> {
    const provider = this.getProvider(providerName)
    const lookup = await provider.lookupRecipient(vknOrTckn)

    const profile: EInvoiceProfile = lookup.isEInvoiceUser ? 'TICARIFATURA' : 'EARSIVFATURA'
    return { profile, lookup }
  }

  /**
   * Dispatch invoice through private integrator to GİB
   */
  async dispatchInvoice(
    invoiceId: number,
    options?: {
      providerName?: string
      profileId?: EInvoiceProfile
    }
  ): Promise<{ result: EInvoiceSendResult; invoice: Invoice }> {
    const invoice = await Invoice.query()
      .where('id', invoiceId)
      .preload('contact')
      .preload('lines')
      .firstOrFail()

    const provider = this.getProvider(options?.providerName || this.defaultProviderName)

    // 1. Auto-determine e-Fatura vs e-Arşiv if not explicitly forced
    if (options?.profileId) {
      invoice.profileId = options.profileId
    } else if (invoice.contact?.taxId) {
      const { profile } = await this.determineProfile(invoice.contact.taxId, provider.name)
      invoice.profileId = profile
    } else {
      invoice.profileId = 'EARSIVFATURA'
    }

    // 2. Guarantee ETTN UUID v4
    ublTrService.ensureInvoiceUuid(invoice)
    await invoice.save()

    // 3. Generate standard GİB UBL-TR 1.2 XML
    const { xml } = await ublTrService.generateUblXml(invoice.id)

    // 4. Send through selected integrator
    const result = await provider.sendInvoice(invoice, xml)

    if (result.success) {
      // Assign official GİB invoice number if received
      if (result.gibInvoiceNumber) {
        invoice.ref = result.gibInvoiceNumber
      }
      invoice.notes = `[e-Dönüşüm / ${provider.name.toUpperCase()}] ETTN: ${result.uuid} | Durum: ${result.statusDescription || result.status}`
      await invoice.save()
    }

    return { result, invoice }
  }

  /**
   * Sync and verify invoice processing status from GİB
   */
  async syncStatus(
    invoiceId: number,
    providerName = this.defaultProviderName
  ): Promise<{ statusResult: EInvoiceStatusResult; invoice: Invoice }> {
    const invoice = await Invoice.findOrFail(invoiceId)
    if (!invoice.uuid) {
      throw new Error('Faturanın ETTN (UUID) bilgisi bulunamadı.')
    }

    const provider = this.getProvider(providerName)
    const statusResult = await provider.getInvoiceStatus(invoice.uuid)

    if (statusResult.status === 'approved') {
      invoice.notes = `[e-Dönüşüm] GİB Onaylandı (${statusResult.gibStatusCode}: ${statusResult.gibStatusDescription})`
      await invoice.save()
    }

    return { statusResult, invoice }
  }
}

export const einvoiceHub = new EInvoiceHubService()
export default einvoiceHub
