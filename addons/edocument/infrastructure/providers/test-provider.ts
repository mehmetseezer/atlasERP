/**
 * Test entegratörü: ağa çıkmaz, belge GİB'e iletilmez. Gerçek entegratör bağlanana kadar akışın bütünü bununla
 * denenir. Durum saklanmaz; senaryo referansa yazılır.
 *
 * Fatura notuna yazılan işaret bir senaryoyu çalıştırır:
 * `[test:gecici-hata]`, `[test:kalici-hata]`, `[test:red]` (alıcı ticari faturayı ya da irsaliyeyi reddeder). Hata
 * işaretleri gelen belgeye verilen yanıtın gerekçesinde de çalışır. Gelen kutusunda sabit örnek belgeler vardır.
 */
import { __, translated } from '@atlas/kernel'
import { ProviderError, type EDocumentProvider } from '../../contracts/index.ts'
import { VIRTUAL_RECEIVER_VKN } from '../../domain/despatch.ts'
import { sampleInbox } from './test-inbox.ts'

function simulateFailure(text: string): void {
  if (text.includes('[test:gecici-hata]'))
    throw new ProviderError(__('Test entegratörü yanıt vermiyor.'), { transient: true, code: 'TEST-503' })
  if (text.includes('[test:kalici-hata]'))
    throw new ProviderError(__('Test entegratörü belgeyi geri çevirdi: şematron denetimi başarısız.'), {
      transient: false,
      code: 'TEST-1150',
    })
}

export const testProvider: EDocumentProvider = translated({
  code: 'test',
  name: 'Test entegratörü',
  description: 'Belge GİB’e iletilmez. VKN’li alıcılar e-Fatura ve e-İrsaliye kullanıcısı, TCKN’li alıcılar değil sayılır; gelen kutusuna üç örnek belge düşer.',
  environments: ['test'],
  fields: [],
  async send(document) {
    simulateFailure(document.xml)
    const answered =
      (document.kind === 'efatura' && document.xml.includes('>TICARIFATURA<')) ||
      (document.kind === 'eirsaliye' && document.receiverVkn !== VIRTUAL_RECEIVER_VKN)
    const outcome = answered ? (document.xml.includes('[test:red]') ? 'rejected' : 'accepted') : 'delivered'
    return { ref: `${outcome}:${document.uuid}` }
  },
  async getStatus(ref) {
    switch (ref.split(':')[0]) {
      case 'rejected':
        return { status: 'rejected', code: 'RED', message: __('Test alıcısı belgeyi reddetti.') }
      case 'accepted':
        return { status: 'accepted', code: 'KABUL', message: __('Test alıcısı belgeyi kabul etti.') }
      default:
        return { status: 'delivered', code: '1300', message: __('Belge alıcıya ulaştı.') }
    }
  },
  async cancel() {},
  async testConnection() {},
  async listInbox() {
    return sampleInbox()
  },
  async respond(response) {
    simulateFailure(response.reason)
  },
  async queryTaxpayer(vkn) {
    const registered = vkn.length === 10
    return {
      title: '',
      isEInvoiceUser: registered,
      efaturaSince: registered ? '2020-01-01' : '',
      aliases: registered ? ['urn:mail:defaultpk@test.invalid'] : [],
      despatch: { isUser: registered, since: registered ? '2020-01-01' : '', aliases: registered ? ['urn:mail:irsaliyepk@test.invalid'] : [] },
    }
  },
})
