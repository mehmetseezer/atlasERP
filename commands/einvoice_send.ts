import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { einvoiceHub } from '../addons/invoicing/services/einvoice_hub_service.ts'
import type { EInvoiceProfile } from '../addons/invoicing/providers/contracts.ts'

export default class EinvoiceSend extends BaseCommand {
  static commandName = 'einvoice:send'
  static description =
    "Satış faturasını GİB UBL-TR 1.2 standart XML formatında özel entegratör üzerinden GİB'e iletir"

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.number({ description: 'Gönderilecek Fatura ID (Veritabanı ID)', required: true })
  declare invoice: number

  @flags.string({
    description: 'Özel entegratör sağlayıcı adı (varsayılan: mock veya rest_integrator)',
    default: 'mock',
  })
  declare provider: string

  @flags.string({ description: 'Fatura profili (TICARIFATURA, TEMELFATURA, EARSIVFATURA)' })
  declare profile: string

  async run() {
    this.logger.info(
      `🚀 ID #${this.invoice} faturası '${this.provider.toUpperCase()}' üzerinden GİB'e iletiliyor...`
    )

    try {
      const { result, invoice } = await einvoiceHub.dispatchInvoice(this.invoice, {
        providerName: this.provider,
        profileId: this.profile as EInvoiceProfile | undefined,
      })

      if (result.success) {
        this.logger.success(`✓ Fatura başarıyla iletildi!`)
        this.logger.info(`   - GİB Fatura No : ${result.gibInvoiceNumber}`)
        this.logger.info(`   - ETTN (UUID)   : ${result.uuid}`)
        this.logger.info(`   - Profil        : ${invoice.profileId}`)
        this.logger.info(`   - Durum Kodu    : ${result.statusCode} (${result.statusDescription})`)
      } else {
        this.logger.error(`❌ Fatura iletilemedi: ${result.errorMessage}`)
      }
    } catch (error: any) {
      this.logger.error(`❌ Hata: ${error.message}`)
    }
  }
}
