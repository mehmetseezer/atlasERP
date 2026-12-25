/**
 * Çek ve senet durum makinesi (Modül Kitapçığı finance, "Durum makinesi" ve iş kuralı 10; ADR-0021).
 * Durum yalnızca bordroyla değişir. Saf TypeScript: I/O yok.
 */
export type InstrumentKind = 'cheque' | 'note'
/** `received`: alınan (müşteri), `issued`: verilen (kendi çek/senedimiz) */
export type InstrumentDirection = 'received' | 'issued'
export const INSTRUMENT_STATES = [
  'draft',
  'portfolio',
  'bank_collection',
  'bank_guarantee',
  'endorsed',
  'issued',
  'paid',
  'bounced',
  'returned',
  'cancelled',
] as const
export type InstrumentState = (typeof INSTRUMENT_STATES)[number]
export const SLIP_TYPES = [
  'receive',
  'issue',
  'endorse',
  'to_collection',
  'to_guarantee',
  'collected',
  'bounced',
  'return',
  'to_portfolio',
] as const
export type SlipType = (typeof SLIP_TYPES)[number]

export interface SlipRule {
  readonly from: readonly InstrumentState[]
  readonly to: InstrumentState
  /** `owner`: evrakın carisi olmalı, `other`: evrakın carisi olamaz (ciro) */
  readonly partner: 'none' | 'owner' | 'other'
  /** `bank`: vadesiz banka hesabı, `money`: kasa ya da vadesiz banka, `drawn`: çekin keşide edildiği hesap (yalnızca çek) */
  readonly account: 'none' | 'bank' | 'money' | 'drawn'
}

const RULES: Record<InstrumentDirection, Partial<Record<SlipType, SlipRule>>> = {
  received: {
    receive: { from: ['draft'], to: 'portfolio', partner: 'owner', account: 'none' },
    endorse: { from: ['portfolio'], to: 'endorsed', partner: 'other', account: 'none' },
    to_collection: { from: ['portfolio'], to: 'bank_collection', partner: 'none', account: 'bank' },
    to_guarantee: { from: ['portfolio'], to: 'bank_guarantee', partner: 'none', account: 'bank' },
    collected: {
      from: ['portfolio', 'bank_collection', 'bank_guarantee'],
      to: 'paid',
      partner: 'none',
      account: 'money',
    },
    bounced: {
      from: ['portfolio', 'bank_collection', 'bank_guarantee', 'endorsed'],
      to: 'bounced',
      partner: 'none',
      account: 'none',
    },
    return: { from: ['portfolio', 'bounced'], to: 'returned', partner: 'owner', account: 'none' },
    to_portfolio: {
      from: ['bank_collection', 'bank_guarantee', 'endorsed', 'bounced'],
      to: 'portfolio',
      partner: 'none',
      account: 'none',
    },
  },
  issued: {
    issue: { from: ['draft'], to: 'issued', partner: 'owner', account: 'drawn' },
    collected: { from: ['issued'], to: 'paid', partner: 'none', account: 'money' },
    bounced: { from: ['issued'], to: 'bounced', partner: 'none', account: 'none' },
    return: { from: ['issued', 'bounced'], to: 'returned', partner: 'owner', account: 'none' },
  },
}

export const slipRule = (direction: InstrumentDirection, type: SlipType): SlipRule | undefined => RULES[direction][type]
/** Evrakı kaydeden bordro (alış, veriş); öbürleri kayıtlı evrakı taşır. */
export const isEntrySlip = (type: SlipType) => type === 'receive' || type === 'issue'

/** Evrak bu durumdayken yapılabilecek işlemler. */
export const nextSlips = (direction: InstrumentDirection, state: InstrumentState): SlipType[] =>
  SLIP_TYPES.filter((t) => !isEntrySlip(t) && RULES[direction][t]?.from.includes(state))

/** Tahsil edilene kadar elimizde ya da bankada duran alınan evrak. */
export const HELD_STATES: readonly InstrumentState[] = ['portfolio', 'bank_collection', 'bank_guarantee']
/** Evrakın geçerli kaydı kalmadığı durumlar: aynı seri numarası yeniden girilebilir. */
export const isReleased = (state: InstrumentState) => state === 'returned' || state === 'cancelled'

/** Değerin bulunduğu yer (ADR-0021, "Değerin yeri"). */
export type Seat = 'owner' | 'endorsee' | 'instrument' | 'money'
export function seatOf(state: InstrumentState): Seat {
  if (state === 'endorsed') return 'endorsee'
  if (state === 'paid') return 'money'
  return state === 'draft' || state === 'bounced' || state === 'returned' || state === 'cancelled'
    ? 'owner'
    : 'instrument'
}

export interface PartnerEffect {
  readonly who: 'owner' | 'endorsee'
  readonly side: 'debit' | 'credit'
  /** true: tahsilat/ödeme gibi açık kalem kapatır; false: geri yazılan borç/alacak, fatura gibi kapatılır */
  readonly settles: boolean
}

/** Geçişin cari hareketleri: değer cariye girerse borç, çıkarsa alacak; verilen evrakta tersi. */
export function partnerEffects(
  direction: InstrumentDirection,
  from: InstrumentState,
  to: InstrumentState
): PartnerEffect[] {
  const [a, b] = [seatOf(from), seatOf(to)]
  if (a === b) return []
  const out: PartnerEffect[] = []
  const received = direction === 'received'
  if (b === 'owner' || b === 'endorsee')
    out.push({ who: b, side: received ? 'debit' : 'credit', settles: b === 'endorsee' })
  if (a === 'owner' || a === 'endorsee')
    out.push({ who: a, side: received ? 'credit' : 'debit', settles: a === 'owner' })
  return out
}

/** Bankada baskı ve taramadan gelen boşluklar numaranın parçası değildir. */
export const normalizeSerial = (text: string) => text.replace(/\s+/g, '').toLocaleUpperCase('tr')

/**
 * Mükerrer kayıt anahtarı (iş kuralı 10): alınan çekte banka, verilen çekte keşide edilen hesap, senette
 * (bankası olmadığı için) cari ile seri numarası.
 */
export function duplicateKey(i: {
  readonly direction: InstrumentDirection
  readonly kind: InstrumentKind
  readonly serialNo: string
  readonly bankId: string | null
  readonly bankAccountId: string | null
  readonly partnerId: string
}): string {
  const scope = i.kind === 'note' ? i.partnerId : i.direction === 'issued' ? i.bankAccountId : i.bankId
  return [i.direction, i.kind, scope ?? '', i.serialNo].join('|')
}
