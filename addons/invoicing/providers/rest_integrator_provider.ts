import type Invoice from '../models/invoice.ts'
import type {
  EInvoiceProviderContract,
  EInvoiceSendResult,
  EInvoiceStatusResult,
  EInvoiceUserLookupResult,
} from './contracts.ts'
import { IntegratorNotConfiguredError } from '../errors.ts'

export interface RestIntegratorConfig {
  apiKey?: string
  username?: string
  password?: string
  companyVkn?: string
  endpointUrl?: string
  isTestEnvironment?: boolean
}

export class RestIntegratorProvider implements EInvoiceProviderContract {
  readonly name = 'rest_integrator'

  constructor(private config: RestIntegratorConfig = {}) {}

  private assertConfigured(): { endpointUrl: string; headers: Record<string, string> } {
    const endpointUrl = this.config.endpointUrl?.trim()
    const hasCredentials = Boolean(
      this.config.apiKey?.trim() || (this.config.username?.trim() && this.config.password?.trim())
    )

    if (!endpointUrl || !hasCredentials) {
      throw new IntegratorNotConfiguredError(
        this.name,
        'endpointUrl ve API anahtarı veya kullanıcı bilgileri zorunludur'
      )
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    }

    if (this.config.apiKey) {
      headers['Authorization'] = `Bearer ${this.config.apiKey}`
    } else if (this.config.username && this.config.password) {
      const encoded = Buffer.from(`${this.config.username}:${this.config.password}`).toString(
        'base64'
      )
      headers['Authorization'] = `Basic ${encoded}`
    }

    return { endpointUrl: endpointUrl.replace(/\/+$/, ''), headers }
  }

  async sendInvoice(invoice: Invoice, xml: string): Promise<EInvoiceSendResult> {
    const { endpointUrl, headers } = this.assertConfigured()

    const response = await fetch(`${endpointUrl}/invoices/send`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        uuid: invoice.uuid,
        profileId: invoice.profileId,
        xml,
      }),
    })

    if (!response.ok) {
      const errorText = await response.text()
      return {
        success: false,
        uuid: invoice.uuid || '',
        gibInvoiceNumber: '',
        status: 'rejected',
        errorMessage: `HTTP ${response.status}: ${errorText}`,
      }
    }

    const payload = (await response.json()) as Partial<EInvoiceSendResult>
    return {
      success: Boolean(payload.success),
      uuid: payload.uuid || invoice.uuid || '',
      gibInvoiceNumber: payload.gibInvoiceNumber || '',
      status: payload.status || 'sent_to_gib',
      statusCode: payload.statusCode,
      statusDescription: payload.statusDescription,
      rawResponse: payload,
    }
  }

  async getInvoiceStatus(uuid: string): Promise<EInvoiceStatusResult> {
    const { endpointUrl, headers } = this.assertConfigured()

    const response = await fetch(`${endpointUrl}/invoices/${encodeURIComponent(uuid)}/status`, {
      method: 'GET',
      headers,
    })

    if (!response.ok) {
      throw new Error(`Integrator status lookup failed with HTTP ${response.status}`)
    }

    return (await response.json()) as EInvoiceStatusResult
  }

  async cancelInvoice(
    uuid: string,
    reason: string
  ): Promise<{ success: boolean; message: string }> {
    const { endpointUrl, headers } = this.assertConfigured()

    const response = await fetch(`${endpointUrl}/invoices/${encodeURIComponent(uuid)}/cancel`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reason }),
    })

    if (!response.ok) {
      return {
        success: false,
        message: `Integrator cancellation failed with HTTP ${response.status}`,
      }
    }

    return (await response.json()) as { success: boolean; message: string }
  }

  async lookupRecipient(vknOrTckn: string): Promise<EInvoiceUserLookupResult> {
    const { endpointUrl, headers } = this.assertConfigured()
    const clean = vknOrTckn.replace(/\D/g, '')

    const response = await fetch(`${endpointUrl}/recipients/${encodeURIComponent(clean)}`, {
      method: 'GET',
      headers,
    })

    if (!response.ok) {
      throw new Error(`Integrator recipient lookup failed with HTTP ${response.status}`)
    }

    return (await response.json()) as EInvoiceUserLookupResult
  }
}
