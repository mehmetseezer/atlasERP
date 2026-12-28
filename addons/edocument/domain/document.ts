/**
 * Giden e-belge kuralları (Modül Kitapçığı edocument, "Durum makinesi" ve iş kuralları 1–4, 10). Saf TypeScript: I/O yok.
 */
import { __, sourceText, translated } from '@atlas/kernel'
export type Kind = 'efatura' | 'earsiv' | 'eirsaliye'
export type InvoiceKind = Exclude<Kind, 'eirsaliye'>
export type InvoiceProfile = 'TEMELFATURA' | 'TICARIFATURA'
export type Profile = InvoiceProfile | 'EARSIVFATURA' | 'TEMELIRSALIYE'
export type UblInvoiceType = 'SATIS' | 'IADE' | 'TEVKIFAT' | 'ISTISNA' | 'OZELMATRAH' | 'IHRACKAYITLI'
/** e-İrsaliyede tek tip vardır */
export type DocumentType = UblInvoiceType | 'SEVK'
export type Status =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'accepted'
  | 'rejected'
  | 'failed'
  | 'error'
  | 'cancel_requested'
  | 'cancelled'

/** Bizim düzenlediğimiz faturalar; alış ve satış iadesini karşı taraf düzenler. */
export const ISSUED_TYPES: ReadonlySet<string> = new Set(['sale', 'purchase_return'])

// --- Durum --------------------------------------------------------------------------------------

/** Entegratöre hiç ulaşmamış belge: düzeltilip yeniden gönderilir, fatura iptalinde sessizce kapanır. */
export const UNSENT: ReadonlySet<Status> = new Set(['queued', 'failed', 'error'])
export const RESENDABLE: ReadonlySet<Status> = new Set(['failed', 'error'])
const RECEIVED: ReadonlySet<Status> = new Set(['sent', 'delivered', 'accepted'])
/** GİB portalında iptal edildiği bildirilebilen belge */
export const canConfirmPortalCancel = (kind: Kind, status: Status) => kind === 'efatura' && RECEIVED.has(status)

/** Entegratöre iletilememiş e-Arşiv iptali yeniden denenebilir. */
export const canRetryCancel = (kind: Kind, status: Status, failures: number) =>
  kind === 'earsiv' && status === 'cancel_requested' && failures > 0

/** Alıcının yanıt verebildiği senaryolar */
export const ANSWERED_PROFILES: readonly Profile[] = ['TICARIFATURA', 'TEMELIRSALIYE']
/** Entegratörden durumu sorulacak belge: ticari faturada ve irsaliyede alıcının yanıtı da beklenir. */
export const needsPolling = (d: { status: Status; profile: Profile }) =>
  d.status === 'sent' || (d.status === 'delivered' && ANSWERED_PROFILES.includes(d.profile))

/** Bu kadar geçici hatadan sonra belge `failed` olur (iş kuralı 7). */
export const MAX_ATTEMPTS = 10
/** Üstel bekleme: 30 sn, 1 dk, 2 dk … en çok 4 saat */
export const retryDelayMs = (failures: number) => Math.min(30_000 * 2 ** Math.max(0, failures - 1), 4 * 3_600_000)

const DAY = 86_400_000
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY)

/** Fatura finansta iptal edilebilir mi (iş kuralı 10); engel varsa gerekçesi. */
export function cancelBlocker(
  d: { kind: Kind; status: Status; documentNo: string; issueDate: string },
  today: string,
  earsivCancelDays: number
): string | undefined {
  // Ret yanıtı faturayı GİB'de iptal eder (e-Fatura İptal, İhtar/İtiraz Bildirim Kılavuzu); geriye defter kaydı kalır.
  if (d.status === 'sending') return __('{documentNo} şu anda entegratöre gönderiliyor; birkaç saniye sonra yeniden deneyin.', { documentNo: d.documentNo })
  if (!RECEIVED.has(d.status)) return undefined
  if (d.kind === 'efatura')
    return __('{documentNo} numaralı e-Fatura alıcıya gönderilmiş. GİB portalından iptal edip e-Belge kaydında bildirin ya da iade faturası düzenleyin.', { documentNo: d.documentNo })
  if (daysBetween(d.issueDate, today) > earsivCancelDays)
    return __('{documentNo} numaralı e-Arşiv faturanın {earsivCancelDays} günlük iptal süresi doldu; iade faturası düzenleyin.', { documentNo: d.documentNo, earsivCancelDays })
  return undefined
}

// --- Numara -------------------------------------------------------------------------------------

export const PREFIX = /^[A-Z0-9]{3}$/
export const MAX_SEQUENCE = 999_999_999

/** Seri (3) + yıl (4) + sıra (9) = 16 karakter */
export const documentNumber = (prefix: string, year: number, no: number) =>
  `${prefix}${year}${String(no).padStart(9, '0')}`
export const DOCUMENT_NO = /^[A-Z0-9]{3}20\d{2}\d{9}$/

// --- Belge türü ve fatura tipi ------------------------------------------------------------------

/** Yurt dışındaki alıcının e-Arşiv faturada kullanılan ortak vergi numarası */
export const FOREIGN_VKN = '2222222222'
/** Kimliği alınmayan nihai tüketici */
export const ANONYMOUS_TCKN = '11111111111'
export const ANONYMOUS_NAME = sourceText('Nihai Tüketici')

/**
 * e-Belge türü (iş kuralı 1): alıcı ve şirket e-Fatura kullanıcısıysa e-Fatura; değilse şirket e-Arşiv
 * kullanıyorsa e-Arşiv; ikisi de değilse kâğıt fatura (undefined).
 */
export function chooseKind(use: { efatura: boolean; earsiv: boolean }, receiverIsUser: boolean): InvoiceKind | undefined {
  if (use.efatura && receiverIsUser) return 'efatura'
  return use.earsiv ? 'earsiv' : undefined
}

export const isActiveOn = (since: string, date: string) => since !== '' && since <= date

/** Senaryo (iş kuralı 2): iade yalnızca temel faturayla düzenlenir. */
export function chooseProfile(kind: InvoiceKind, type: UblInvoiceType, receiver: InvoiceProfile | '', company: InvoiceProfile): Profile {
  if (kind === 'earsiv') return 'EARSIVFATURA'
  return type === 'IADE' ? 'TEMELFATURA' : receiver || company
}

export interface TypeInput {
  readonly isReturn: boolean
  readonly taxes: ReadonlyArray<{ readonly type: string; readonly withholdingCode: string; readonly exemptionCode: string }>
}
export type TypeResult =
  | { readonly type: UblInvoiceType }
  /** Bu sürümün üretmediği belge: portaldan düzenlenir */
  | { readonly unsupported: string }
  /** Faturada düzeltilmesi gereken durum */
  | { readonly issue: string }

const UNSUPPORTED_CODES: Readonly<Record<string, string>> = translated({
  '301': 'Mal ihracatı faturası (301) gümrük bilgileri ister',
  '308': 'Yatırım teşvik faturası (308) teşvik belgesi bilgileri ister',
  '339': 'Yatırım teşvik faturası (339) teşvik belgesi bilgileri ister',
  '555': 'Oran kontrolüne tabi olmayan satışta (555) KDV hesaplanmış olmalı',
  '702': 'DİİB kapsamındaki satış (702) satır kodları ister',
})
/** İstisna olmayan diğer işlemler (151 ÖTV, 351 KDV) */
const NOT_EXEMPT = new Set(['151', '351'])
/** GİB kod listesi: 7xx ihraç kayıtlı, 8xx özel matrah. */
const typeOfCode = (code: string): UblInvoiceType =>
  code.startsWith('7') ? 'IHRACKAYITLI' : code.startsWith('8') ? 'OZELMATRAH' : NOT_EXEMPT.has(code) ? 'SATIS' : 'ISTISNA'

/** Fatura tipi vergi dökümünden türetilir (iş kuralı 3). */
export function invoiceTypeOf(input: TypeInput): TypeResult {
  if (input.taxes.some((t) => t.type === 'income_withholding'))
    return { unsupported: __('Stopajlı fatura bu sürümde e-belgeye çevrilmiyor') }
  const codes = [...new Set(input.taxes.map((t) => t.exemptionCode).filter(Boolean))]
  const blocked = codes.find((c) => UNSUPPORTED_CODES[c])
  if (blocked) return { unsupported: __('{blocked}; bu sürümde e-belgeye çevrilmiyor', { blocked: UNSUPPORTED_CODES[blocked] }) }
  if (input.isReturn)
    return input.taxes.length ? { type: 'IADE' } : { unsupported: __('KDV satırı olmayan alışın iadesi e-belgeye çevrilmiyor') }
  const types = new Set(codes.map(typeOfCode))
  types.delete('SATIS')
  if (input.taxes.some((t) => t.withholdingCode)) types.add('TEVKIFAT')
  if (types.size > 1)
    return { issue: __('Tevkifatlı, istisnalı, özel matrahlı ve ihraç kayıtlı satırlar aynı e-belgede olamaz; ayrı fatura düzenleyin.') }
  return { type: [...types][0] ?? 'SATIS' }
}
