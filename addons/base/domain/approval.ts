/**
 * Onay motoru kuralları (Modül Kitapçığı 5.3 ve base kural 8). Saf fonksiyonlar; tablo erişimi yok.
 *
 * - Kurallar öncelik sırasıyla (küçük sayı önce) değerlendirilir; ilk eşleşen uygulanır.
 * - Tutar koşulu: alt sınır dahil, üst sınır hariç (100.000 altı / 100.000 ve üstü).
 * - Adımlar sıralı; aynı adımdaki onaylayıcılar paralel.
 * - Belgeyi oluşturan kişi kendi belgesini onaylayamaz.
 */
import { translated } from '@atlas/kernel'

export type ApproverType = 'user' | 'role_any' | 'role_all'
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn'

export const APPROVER_TYPES: readonly ApproverType[] = ['user', 'role_any', 'role_all']

export const APPROVER_TYPE_LABELS: Readonly<Record<ApproverType, string>> = translated({
  user: 'Tek kişi',
  role_any: 'Roldeki herhangi biri',
  role_all: 'Roldeki herkes',
})

export const APPROVAL_STATUS_LABELS: Readonly<Record<ApprovalStatus, string>> = translated({
  pending: 'Onay bekliyor',
  approved: 'Onaylandı',
  rejected: 'Reddedildi',
  withdrawn: 'Geri çekildi',
})

/** `sales.order` gibi: modül kimliği, nokta, belge adı. */
export const DOCUMENT_TYPE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/

const DECIMAL = /^-?\d{1,15}(\.\d{1,4})?$/
const SCALE = 10_000n

export function isDecimal(value: string): boolean {
  return DECIMAL.test(value)
}

/** Ondalık metni 4 basamaklı tamsayıya çevirir (kayan nokta hatası olmadan karşılaştırma için). */
export function toScaled(value: string): bigint {
  if (!DECIMAL.test(value)) throw new Error(`geçersiz tutar: ${value}`)
  const negative = value.startsWith('-')
  const [whole, frac = ''] = (negative ? value.slice(1) : value).split('.')
  const scaled = BigInt(whole!) * SCALE + BigInt((frac + '0000').slice(0, 4))
  return negative ? -scaled : scaled
}

export interface RuleCandidate {
  readonly id: string
  readonly priority: number
  readonly documentType: string
  readonly minAmount: string | null
  readonly maxAmount: string | null
  readonly currency: string | null
  readonly isActive: boolean
}

export interface ApprovalSubject {
  readonly documentType: string
  readonly amount: string | null
  readonly currency: string | null
}

export function ruleMatches(rule: RuleCandidate, subject: ApprovalSubject): boolean {
  if (!rule.isActive || rule.documentType !== subject.documentType) return false
  if (rule.currency && rule.currency !== subject.currency) return false
  if (rule.minAmount === null && rule.maxAmount === null) return true
  // Tutar koşulu olan kural, tutarı olmayan belgeye uygulanmaz.
  if (subject.amount === null) return false
  const amount = toScaled(subject.amount)
  if (rule.minAmount !== null && amount < toScaled(rule.minAmount)) return false
  if (rule.maxAmount !== null && amount >= toScaled(rule.maxAmount)) return false
  return true
}

/** Öncelik sırasıyla ilk eşleşen kural; eşitlikte kimlik sırası (kararlı sonuç). */
export function selectRule<R extends RuleCandidate>(rules: readonly R[], subject: ApprovalSubject): R | undefined {
  return [...rules]
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))
    .find((rule) => ruleMatches(rule, subject))
}

export interface StepState {
  readonly approverType: ApproverType
  /** Adımın onaylayıcıları (talep sahibi çıkarılmış). */
  readonly approvers: readonly string[]
  /** Bu adımda onay vermiş kullanıcılar. */
  readonly approvedBy: readonly string[]
}

/** Adım tamamlandı mı: "roldeki herkes" için hepsi, diğerlerinde bir onay yeter. */
export function stepComplete(step: StepState): boolean {
  const approved = new Set(step.approvedBy)
  if (step.approverType === 'role_all') return step.approvers.every((id) => approved.has(id))
  return step.approvers.some((id) => approved.has(id))
}

export type ActDenial = 'not-pending' | 'own-document' | 'not-approver' | 'already-acted'

export const ACT_DENIAL_MESSAGES: Readonly<Record<ActDenial, string>> = translated({
  'not-pending': 'Talep artık onay beklemiyor.',
  'own-document': 'Kendi belgenizi onaylayamazsınız.',
  'not-approver': 'Bu adımın onaylayıcısı değilsiniz.',
  'already-acted': 'Bu adımda zaten işlem yaptınız.',
})

/** Kullanıcı bu talebin şu anki adımında işlem yapabilir mi? */
export function canAct(input: {
  readonly status: ApprovalStatus
  readonly requestedBy: string
  readonly userId: string
  readonly step: StepState
}): ActDenial | null {
  if (input.status !== 'pending') return 'not-pending'
  if (input.userId === input.requestedBy) return 'own-document'
  if (!input.step.approvers.includes(input.userId)) return 'not-approver'
  if (input.step.approvedBy.includes(input.userId)) return 'already-acted'
  return null
}

// --- Vekâlet (iş kuralı 9) ---------------------------------------------------------------------

export interface DelegationWindow {
  /** YYYY-AA-GG, iki uç dahil */
  readonly validFrom: string
  readonly validTo: string
  /** Boş: bütün belge türleri */
  readonly documentTypes: readonly string[]
}

/** Vekâlet bu gün ve belge türü için geçerli mi? */
export function delegationCovers(d: DelegationWindow, documentType: string | null, today: string): boolean {
  if (today < d.validFrom || today > d.validTo) return false
  return documentType === null || d.documentTypes.length === 0 || d.documentTypes.includes(documentType)
}

/**
 * Kullanıcı adımda kimin yerine işlem yapar: kendisi onaylayıcıysa kendisi; değilse vekâlet veren
 * onaylayıcılardan henüz onay vermemiş ilki. Asıl kullanıcı da işlem yapabilir; ilk işlem geçerlidir.
 */
export function pickActor(
  userId: string,
  step: StepState,
  principals: ReadonlySet<string>
): { readonly as: string; readonly onBehalfOf: string | null } {
  if (step.approvers.includes(userId)) return { as: userId, onBehalfOf: null }
  const candidates = step.approvers.filter((id) => principals.has(id))
  const who = candidates.find((id) => !step.approvedBy.includes(id)) ?? candidates[0]
  return who ? { as: who, onBehalfOf: who } : { as: userId, onBehalfOf: null }
}
