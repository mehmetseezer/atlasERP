/** KVKK ve ticari ileti izinlerinin ekrandaki adları. */
import { __, translated } from '@atlas/kernel'
import type { ConsentChannelDto, ConsentTypeDto } from '../../contracts/index.ts'

export const CONSENT_LABELS: Record<ConsentTypeDto, string> = translated({
  disclosure: 'Aydınlatma metni',
  marketing_email: 'E-posta ile ileti',
  marketing_sms: 'SMS ile ileti',
  marketing_call: 'Telefonla arama',
})
export const CHANNEL_LABELS: Record<ConsentChannelDto, string> = translated({
  form: 'İmzalı form',
  web: 'Web sitesi',
  email: 'E-posta',
  phone: 'Telefon',
  iys: 'İYS',
  other: 'Diğer',
})
export const CONSENT_TYPES = Object.keys(CONSENT_LABELS) as ConsentTypeDto[]

export const consentBadge = (type: ConsentTypeDto, state: boolean | null) =>
  state === null
    ? { text: __('Kayıt yok'), variant: 'neutral' }
    : type === 'disclosure'
      ? { text: __('Yapıldı'), variant: 'success' }
      : state
        ? { text: __('İzin var'), variant: 'success' }
        : { text: __('Geri alındı'), variant: 'danger' }
