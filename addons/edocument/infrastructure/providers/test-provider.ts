/**
 * Test entegratörü: ağa çıkmaz, belge GİB'e iletilmez. Gerçek entegratör bağlanana kadar akışın bütünü bununla
 * denenir. Durum saklanmaz; senaryo referansa yazılır.
 *
 * Fatura notuna yazılan işaret bir senaryoyu çalıştırır:
 * `[test:gecici-hata]`, `[test:kalici-hata]`, `[test:red]` (alıcı ticari faturayı reddeder).
 */
import { ProviderError, type EDocumentProvider } from '../../contracts/index.ts'

export const testProvider: EDocumentProvider = {
  code: 'test',
  name: 'Test entegratörü',
  description: 'Belge GİB’e iletilmez. VKN’li alıcılar e-Fatura kullanıcısı, TCKN’li alıcılar değil sayılır.',
  environments: ['test'],
  fields: [],
  async send(document) {
    if (document.xml.includes('[test:gecici-hata]'))
      throw new ProviderError('Test entegratörü yanıt vermiyor.', { transient: true, code: 'TEST-503' })
    if (document.xml.includes('[test:kalici-hata]'))
      throw new ProviderError('Test entegratörü belgeyi geri çevirdi: şematron denetimi başarısız.', {
        transient: false,
        code: 'TEST-1150',
      })
    const outcome =
      document.kind === 'efatura' && document.xml.includes('>TICARIFATURA<')
        ? document.xml.includes('[test:red]')
          ? 'rejected'
          : 'accepted'
        : 'delivered'
    return { ref: `${outcome}:${document.uuid}` }
  },
  async getStatus(ref) {
    switch (ref.split(':')[0]) {
      case 'rejected':
        return { status: 'rejected', code: 'RED', message: 'Test alıcısı faturayı reddetti.' }
      case 'accepted':
        return { status: 'accepted', code: 'KABUL', message: 'Test alıcısı faturayı kabul etti.' }
      default:
        return { status: 'delivered', code: '1300', message: 'Belge alıcıya ulaştı.' }
    }
  },
  async cancel() {},
  async testConnection() {},
  async queryTaxpayer(vkn) {
    const registered = vkn.length === 10
    return {
      title: '',
      isEInvoiceUser: registered,
      efaturaSince: registered ? '2020-01-01' : '',
      aliases: registered ? ['urn:mail:defaultpk@test.invalid'] : [],
    }
  },
}
