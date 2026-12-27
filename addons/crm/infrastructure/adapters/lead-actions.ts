/**
 * Adaylar: düğmelerin başka modüllerdeki işi (üreten: atlas make:entity). Komutlar çağıranın
 * transaction'ına katılır: biri hata verirse durum da değişmez.
 */
import { __ } from '@atlas/kernel'
import { withInputLabels, type CommandBus } from '@atlas/sdk'
import { CreatePartner as ContactsCreatePartner } from '@atlas/addon-contacts/contracts'
import { CreateOpportunity } from '../../contracts/index.ts'
import type { LeadActions } from '../../application/lead.ts'

export const leadActions = (commands: () => CommandBus): LeadActions => ({
  async run(id, record) {
    switch (id) {
      case 'qualify':
        // Alan doluysa var olan kayıt kullanılır.
        if (record.partnerId) return undefined
        return (await withInputLabels({ 'taxNumber': __('Vergi no'), 'taxOfficeId': __('Vergi dairesi'), 'name': __('Şirket'), 'phone': __('Telefon'), 'email': __('E-posta') }, () => commands().dispatch(ContactsCreatePartner, { kind: 'company' as const, name: record.companyName, countryCode: 'TR', ...(record.taxNumber ? { taxNumber: record.taxNumber } : {}), ...(record.taxOfficeId ? { taxOfficeId: record.taxOfficeId } : {}), roles: ['prospect' as const], ...(record.email ? { email: record.email } : {}), ...(record.phone ? { phone: record.phone } : {}) }))).id
      case 'convert':
        return (await withInputLabels({ 'name': __('Konu'), 'partnerId': __('Cari'), 'stageId': __('Fırsat aşaması'), 'ownerId': __('Sahip'), 'campaignId': __('Kampanya') }, () => commands().dispatch(CreateOpportunity, { name: record.title, partnerId: record.partnerId!, stageId: record.stageId!, ...(record.ownerId ? { ownerId: record.ownerId } : {}), ...(record.campaignId ? { campaignId: record.campaignId } : {}), lines: [] }))).id
      default:
        return undefined
    }
  },
})
