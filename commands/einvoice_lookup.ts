import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { einvoiceHub } from '../addons/invoicing/services/einvoice_hub_service.ts'

export default class EinvoiceLookup extends BaseCommand {
  static commandName = 'einvoice:lookup'
  static description =
    'GİB e-Fatura mükellef posta kutusu sorgulaması yapar (e-Fatura mı e-Arşiv mi?)'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Vergi Kimlik No (VKN) veya T.C. Kimlik No (TCKN)', required: true })
  declare vkn: string

  async run() {
    this.logger.info(`🔍 '${this.vkn}' için GİB e-Fatura mükellef kaydı sorgulanıyor...`)

    const { profile, lookup } = await einvoiceHub.determineProfile(this.vkn)

    this.logger.info('====================================================================')
    this.logger.info('🇹🇷 GİB E-DÖNÜŞÜM MÜKELLEF SORGULAMA SONUCU')
    this.logger.info('====================================================================')
    this.logger.info(` VKN / TCKN       : ${lookup.vknOrTckn}`)
    this.logger.info(
      ` e-Fatura Mükellefi: ${lookup.isEInvoiceUser ? 'EVET (Kayıtlı)' : 'HAYIR (Kayıtsız)'}`
    )
    this.logger.info(
      ` Kesilecek Fatura : ${profile === 'TICARIFATURA' ? '📄 e-Fatura (Ticari/Temel)' : '✉️  e-Arşiv Fatura'}`
    )

    if (lookup.isEInvoiceUser) {
      this.logger.info(` Kurum Unvanı     : ${lookup.title || '-'}`)
      this.logger.info(` Posta Kutusu (PK): ${lookup.defaultAlias || lookup.aliases[0] || '-'}`)
    }
    this.logger.info('====================================================================')
  }
}
