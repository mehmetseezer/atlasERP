/**
 * Deneme yazar kasası: cihaza gitmez, mali fiş basılmaz. Gerçek ÖKC bağlanana kadar kasa akışının bütünü bununla denenir.
 * Fiş numarası satışın kimliğinden türer; aynı satış yeniden gelirse aynı numara döner.
 *
 * Sicil no `HATA` ise her satış reddedilir, `KOPUK` ise yanıt alınamaz.
 */
import { __, translated } from '@atlas/kernel'
import { EcrError, type EcrDevice, type EcrProvider } from '../../contracts/index.ts'

function assertReachable({ deviceId }: EcrDevice): void {
  if (deviceId === 'HATA') throw new EcrError(__('Deneme yazar kasası satışı reddetti: kâğıt bitti.'))
  if (deviceId === 'KOPUK') throw new Error('timeout')
}

export const testEcr: EcrProvider = translated({
  code: 'test',
  name: 'Deneme yazar kasası (mali fiş basılmaz)',
  async sale(device, { receiptId }) {
    assertReachable(device)
    return { receiptNo: `DNM-${receiptId.slice(-8).toUpperCase()}` }
  },
  async void(device) {
    assertReachable(device)
  },
  async zReport(device) {
    assertReachable(device)
    return { zReportNo: `Z-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}` }
  },
  async status({ deviceId }) {
    return deviceId === 'HATA' || deviceId === 'KOPUK' ? { ready: false, message: __('Deneme arızası') } : { ready: true, message: __('Deneme cihazı hazır') }
  },
})
