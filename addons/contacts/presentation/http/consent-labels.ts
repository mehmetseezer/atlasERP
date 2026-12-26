/** KVKK ve ticari ileti izinlerinin ekrandaki adları. */
import type { ConsentChannelDto, ConsentTypeDto } from '../../contracts/index.ts'

export const CONSENT_LABELS: Record<ConsentTypeDto, string> = {
  disclosure: 'Aydınlatma metni',
  marketing_email: 'E-posta ile ileti',
  marketing_sms: 'SMS ile ileti',
  marketing_call: 'Telefonla arama',
}
export const CHANNEL_LABELS: Record<ConsentChannelDto, string> = {
  form: 'İmzalı form',
  web: 'Web sitesi',
  email: 'E-posta',
  phone: 'Telefon',
  iys: 'İYS',
  other: 'Diğer',
}
export const CONSENT_TYPES = Object.keys(CONSENT_LABELS) as ConsentTypeDto[]

export const consentBadge = (type: ConsentTypeDto, state: boolean | null) =>
  state === null
    ? { text: 'Kayıt yok', variant: 'neutral' }
    : type === 'disclosure'
      ? { text: 'Yapıldı', variant: 'success' }
      : state
        ? { text: 'İzin var', variant: 'success' }
        : { text: 'Geri alındı', variant: 'danger' }
