/**
 * Test modülü: e-Belge koduna dokunmadan eklenen entegratör. Gerçek adaptör ağ çağrısı yapar; bu, gelen ayarları
 * referansa ve hata iletisine yazar ki test hangi bağlantının kullanıldığını görebilsin.
 */
import { defineModule } from '@atlas/sdk'
import {
  EDocumentIntegrators,
  ProviderError,
  type EDocumentProvider,
  type ProviderContext,
} from '@atlas/addon-edocument/contracts'

const login = (ctx: ProviderContext) => {
  if (ctx.settings.password !== 'dogru-parola')
    throw new ProviderError(`${ctx.settings.username} oturum açamadı.`, { transient: false, code: '401' })
}
const demo: EDocumentProvider = {
  code: 'demo',
  name: 'Demo entegratör',
  description: 'Testlerde kullanılır.',
  environments: ['test', 'live'],
  fields: [
    {
      key: 'service-url',
      label: 'Servis adresi',
      type: 'url',
      required: true,
      defaults: { test: 'https://test.demo.invalid', live: 'https://demo.invalid' },
    },
    { key: 'username', label: 'Kullanıcı adı', type: 'text', required: true },
    { key: 'password', label: 'Parola', type: 'password', required: true },
    { key: 'package', label: 'Paket', type: 'select', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
  ],
  async send(document, ctx) {
    login(ctx)
    return { ref: `demo:${ctx.environment}:${ctx.settings['service-url']}:${document.uuid}` }
  },
  async getStatus(ref, ctx) {
    login(ctx)
    return { status: 'delivered', code: '1300', message: `Demo: ${ref.split(':')[1]}` }
  },
  async cancel(_ref, ctx) {
    login(ctx)
  },
  async queryTaxpayer(vkn) {
    return {
      title: 'Demo mükellefi',
      isEInvoiceUser: vkn.length === 10,
      efaturaSince: '',
      aliases: ['urn:mail:demopk@test.invalid'],
    }
  },
  testConnection: async (ctx) => login(ctx),
}

export default defineModule({
  register(ctx) {
    ctx.extensions.provide(EDocumentIntegrators, () => [demo])
  },
})
