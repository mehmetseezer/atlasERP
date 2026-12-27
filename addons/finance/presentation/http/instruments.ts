/** Çek/senet ekranlarının ortak etiketleri. */
import { translated } from '@atlas/kernel'
import type {
  InstrumentDirectionDto,
  InstrumentKindDto,
  InstrumentSlipTypeDto,
  InstrumentStateDto,
} from '../../contracts/index.ts'

export const KIND: Record<InstrumentKindDto, string> = translated({ cheque: 'Çek', note: 'Senet' })
export const INSTRUMENT_STATE: Record<InstrumentStateDto, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak bordroda', variant: 'neutral' },
  portfolio: { text: 'Portföyde', variant: 'info' },
  bank_collection: { text: 'Tahsilde', variant: 'info' },
  bank_guarantee: { text: 'Teminatta', variant: 'info' },
  endorsed: { text: 'Ciro edildi', variant: 'neutral' },
  issued: { text: 'Verildi', variant: 'info' },
  paid: { text: 'Ödendi', variant: 'success' },
  bounced: { text: 'Karşılıksız', variant: 'danger' },
  returned: { text: 'İade edildi', variant: 'neutral' },
  cancelled: { text: 'İptal', variant: 'neutral' },
})

type Operation = `${InstrumentDirectionDto}:${InstrumentSlipTypeDto}`
/** Bordro işlemleri; formda tek seçimle yön ve işlem birlikte belirlenir. */
export const OPERATIONS: ReadonlyArray<{ readonly value: Operation; readonly label: string; readonly short: string }> = translated([
  { value: 'received:receive', label: 'Alınan · Giriş (müşteriden alış)', short: 'Giriş' },
  { value: 'received:endorse', label: 'Alınan · Ciro', short: 'Ciro et' },
  { value: 'received:to_collection', label: 'Alınan · Bankaya tahsile verme', short: 'Tahsile ver' },
  { value: 'received:to_guarantee', label: 'Alınan · Bankaya teminata verme', short: 'Teminata ver' },
  { value: 'received:collected', label: 'Alınan · Tahsil', short: 'Tahsil et' },
  { value: 'received:bounced', label: 'Alınan · Karşılıksız', short: 'Karşılıksız' },
  { value: 'received:return', label: 'Alınan · Müşteriye iade', short: 'İade et' },
  { value: 'received:to_portfolio', label: 'Alınan · Portföye geri alma', short: 'Portföye al' },
  { value: 'issued:issue', label: 'Verilen · Veriş (tedarikçiye)', short: 'Ver' },
  { value: 'issued:collected', label: 'Verilen · Ödeme', short: 'Öde' },
  { value: 'issued:bounced', label: 'Verilen · Karşılıksız', short: 'Karşılıksız' },
  { value: 'issued:return', label: 'Verilen · Geri alma', short: 'Geri al' },
])
export const operationOf = (s: { direction: InstrumentDirectionDto; type: InstrumentSlipTypeDto }) =>
  OPERATIONS.find((o) => o.value === `${s.direction}:${s.type}`)!

/** Formda görünen alanlar */
export const WITH_PARTNER: readonly string[] = [
  'received:receive',
  'received:endorse',
  'received:return',
  'issued:issue',
  'issued:return',
]
export const WITH_BANK: readonly string[] = ['received:to_collection', 'received:to_guarantee', 'issued:issue']
export const WITH_MONEY: readonly string[] = ['received:collected', 'issued:collected']

export const instrumentHref = (i: { id: string; direction: InstrumentDirectionDto }) =>
  `/finance/${i.direction === 'received' ? 'instruments' : 'issued-instruments'}/${i.id}`
