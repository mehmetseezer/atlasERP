/**
 * Hesap belirleme (Modül Kitapçığı accounting, iş kuralları 4 ve 5): hesap rolleri, varsayılan kurallar ve bir
 * satır için geçerli kuralın seçimi. Saf TypeScript: I/O yok.
 */
import { costSetIssue, type CostSet } from './chart.ts'

export const INVOICE_POSTED = 'finance.invoice-posted.v1'
export const PAYMENT_POSTED = 'finance.payment-posted.v1'
export const CASH_ENTRY_POSTED = 'finance.cash-entry-posted.v1'
export const TRANSFER_POSTED = 'finance.bank-transfer-posted.v1'
export const INSTRUMENT_SLIP_POSTED = 'finance.instrument-slip-posted.v1'

export const PAYROLL_POSTED = 'payroll.payroll-posted.v1'

export type Condition = 'partnerGroup' | 'category' | 'tax' | 'currency' | 'costCenter'

interface RoleInfo {
  readonly label: string
  /** Rolün geçtiği olaylar */
  readonly events: readonly string[]
  /** Kuralda verilebilecek koşullar */
  readonly conditions: readonly Condition[]
  /** Varsayılan hesaplar; 7. sınıfta 7/A ve 7/B seçeneğinin hesabı ayrı ayrı. Boşsa kuralı kullanıcı ekler. */
  readonly defaults: readonly string[]
}

const INVOICE = [INVOICE_POSTED]
const MONEY = [PAYMENT_POSTED, CASH_ENTRY_POSTED, TRANSFER_POSTED, INSTRUMENT_SLIP_POSTED]
const line = (label: string, defaults: readonly string[]): RoleInfo => ({
  label,
  events: INVOICE,
  conditions: ['partnerGroup', 'category', 'currency'],
  defaults,
})
const tax = (label: string, defaults: readonly string[]): RoleInfo => ({
  label,
  events: INVOICE,
  conditions: ['partnerGroup', 'tax', 'currency'],
  defaults,
})
const partner = (label: string, account: string): RoleInfo => ({
  label,
  events: [INVOICE_POSTED, PAYMENT_POSTED, INSTRUMENT_SLIP_POSTED],
  conditions: ['partnerGroup', 'currency'],
  defaults: [account],
})
const money = (label: string, account: string): RoleInfo => ({
  label,
  events: MONEY,
  conditions: ['currency'],
  defaults: [account],
})
/** Çek ve senet: portföy, tahsil ve teminat ayrı roldür; alt hesap açan şirket kuralını değiştirir (ADR-0021). */
const instrument = (label: string, account: string): RoleInfo => ({
  label,
  events: [INSTRUMENT_SLIP_POSTED],
  conditions: ['partnerGroup', 'currency'],
  defaults: [account],
})
const counter = (label: string): RoleInfo => ({
  label,
  events: [CASH_ENTRY_POSTED],
  conditions: ['currency'],
  defaults: [],
})

const payroll = (label: string, defaults: readonly string[], conditions: readonly Condition[] = []): RoleInfo => ({
  label,
  events: [PAYROLL_POSTED],
  conditions,
  defaults,
})
/** Ücret gideri: 7/A'da masraf merkezinin türüne göre ayrı hesap, 7/B'de tek çeşit hesabı. */
const wages = (label: string, account: string): RoleInfo => payroll(label, [account, '791'], ['costCenter'])

export const ROLES = {
  customer: partner('Alıcı', '120'),
  supplier: partner('Satıcı', '320'),
  sales_goods: line('Satış geliri (ticari mal)', ['600']),
  sales_service: line('Satış geliri (hizmet)', ['600']),
  sales_export: line('Yurt dışı satış geliri', ['601']),
  sales_expense: line('Gider yansıtma geliri', ['602']),
  sales_asset: line('Sabit kıymet satışı', []),
  sales_return: line('Satıştan iade', ['610']),
  purchase_goods: line('Alış (ticari mal)', ['153']),
  purchase_service: line('Alış (hizmet)', ['770', '793']),
  purchase_expense: line('Alış (masraf)', ['770', '794']),
  purchase_asset: line('Alış (sabit kıymet)', []),
  vat_output: tax('Hesaplanan KDV', ['391']),
  vat_input: tax('İndirilecek KDV', ['191']),
  vat_withheld_sale: tax('Satışta tevkif edilen KDV', ['136']),
  vat_withheld_purchase: tax('Alışta tevkif edilen KDV (sorumlu sıfatıyla)', ['360']),
  other_tax_sale: tax('Satışta diğer vergiler', ['360']),
  other_tax_purchase: tax('Alışta diğer vergiler', ['770', '795']),
  income_tax_sale: tax('Satışta kesilen stopaj (peşin ödenen vergi)', ['193']),
  income_tax_purchase: tax('Alışta kesilen stopaj', ['360']),
  cash: money('Kasa', '100'),
  bank: money('Banka', '102'),
  pos: money('POS hesabı', '108'),
  credit_card: money('Şirket kredi kartı', '309'),
  loan: money('Kredi hesabı', '300'),
  cheque_portfolio: instrument('Portföydeki çekler', '101'),
  cheque_collection: instrument('Tahsildeki çekler', '101'),
  cheque_guarantee: instrument('Teminattaki çekler', '101'),
  note_portfolio: instrument('Portföydeki senetler', '121'),
  note_collection: instrument('Tahsildeki senetler', '121'),
  note_guarantee: instrument('Teminattaki senetler', '121'),
  cheque_issued: instrument('Verilen çekler', '103'),
  note_issued: instrument('Verilen senetler', '321'),
  cash_entry_in: counter('Kasa/banka giriş fişi karşı hesabı'),
  cash_entry_out: counter('Kasa/banka çıkış fişi karşı hesabı'),
  payroll_cost_admin: wages('Ücret gideri (yönetim)', '770'),
  payroll_cost_sales: wages('Ücret gideri (satış ve pazarlama)', '760'),
  payroll_cost_production: wages('Ücret gideri (üretim)', '730'),
  payroll_cost_service: wages('Ücret gideri (hizmet üretimi)', '740'),
  payroll_net: payroll('Personele ödenecek net ücret', ['335']),
  payroll_income_tax: payroll('Ücretten kesilen gelir vergisi', ['360']),
  payroll_stamp_tax: payroll('Ücretten kesilen damga vergisi', ['360']),
  payroll_sgk: payroll('SGK primi (işçi ve işveren)', ['361']),
  payroll_unemployment: payroll('İşsizlik sigortası (işçi ve işveren)', ['361']),
  payroll_incentive: payroll('SGK teşviki', ['602']),
  payroll_advance: payroll('Personel avansı mahsubu', ['196']),
  payroll_receivable: payroll('Personelden alacak mahsubu', ['135']),
  payroll_garnishment: payroll('İcra ve nafaka kesintisi', ['369']),
  payroll_pension: payroll('Bireysel emeklilik kesintisi', ['369']),
  payroll_union: payroll('Sendika aidatı kesintisi', ['369']),
  payroll_insurance: payroll('Sigorta primi kesintisi', ['369']),
  payroll_deduction: payroll('Diğer ücret kesintisi', ['369']),
} as const satisfies Record<string, RoleInfo>

export type AccountRole = keyof typeof ROLES
export const roleInfo = (role: AccountRole): RoleInfo => ROLES[role]
/** Yalnızca verilen olayda geçen roller */
export const rolesOf = (event: string): AccountRole[] =>
  (Object.keys(ROLES) as AccountRole[]).filter((r) => roleInfo(r).events.every((e) => e === event))
export const isRole = (role: string): role is AccountRole => Object.hasOwn(ROLES, role)

export interface DefaultRule {
  readonly role: AccountRole
  readonly accountCode: string
}
export const defaultRules = (): DefaultRule[] =>
  (Object.keys(ROLES) as AccountRole[]).flatMap((role) =>
    roleInfo(role).defaults.map((accountCode) => ({ role, accountCode }))
  )

/** Kuralın geçerli olduğu maliyet seçeneği; 7. sınıf dışındaki hesap ikisinde de geçerlidir. */
export const costSetOf = (accountCode: string): CostSet | '' =>
  !accountCode.startsWith('7') ? '' : accountCode.startsWith('79') ? '7B' : '7A'

export interface Rule {
  readonly id: string
  readonly eventType: string
  readonly role: string
  readonly partnerGroupId: string | null
  readonly categoryId: string | null
  readonly taxId: string | null
  readonly currencyCode: string | null
  readonly costCenterId: string | null
  readonly priority: number
  readonly accountCode: string
}

export interface RuleContext {
  readonly eventType: string
  readonly role: AccountRole
  readonly costSet: CostSet
  readonly currencyCode: string
  /** Kaydın kendisi ve üstleri, en yakından uzağa */
  readonly partnerGroups: readonly string[]
  readonly categories: readonly string[]
  readonly costCenters: readonly string[]
  readonly taxId: string | null
}

/**
 * Önce büyük öncelik; eşitse koşulu çok olan, sonra koşulu en yakın üst kayda bağlı olan, sonra olay türü
 * verilmiş kural geçerlidir.
 */
export function selectRule<R extends Rule>(rules: readonly R[], ctx: RuleContext): R | undefined {
  const scored: Array<{ rule: R; score: readonly number[] }> = []
  for (const rule of rules) {
    if (rule.role !== ctx.role || (rule.eventType && rule.eventType !== ctx.eventType)) continue
    if (costSetIssue(rule.accountCode, ctx.costSet)) continue
    if (rule.taxId && rule.taxId !== ctx.taxId) continue
    if (rule.currencyCode && rule.currencyCode !== ctx.currencyCode) continue
    const group = rule.partnerGroupId ? ctx.partnerGroups.indexOf(rule.partnerGroupId) : 0
    const category = rule.categoryId ? ctx.categories.indexOf(rule.categoryId) : 0
    const center = rule.costCenterId ? ctx.costCenters.indexOf(rule.costCenterId) : 0
    if (group < 0 || category < 0 || center < 0) continue
    const conditions = [rule.partnerGroupId, rule.categoryId, rule.taxId, rule.currencyCode, rule.costCenterId].filter(
      Boolean
    ).length
    scored.push({ rule, score: [rule.priority, conditions, -(group + category + center), rule.eventType ? 1 : 0] })
  }
  scored.sort((a, b) => {
    const at = a.score.findIndex((v, i) => v !== b.score[i])
    return at < 0 ? a.rule.id.localeCompare(b.rule.id) : b.score[at]! - a.score[at]!
  })
  return scored[0]?.rule
}

/** Aynı satır için hangisinin geçerli olacağı belirsiz kalan iki kural. */
export const sameRule = (a: Rule, b: Rule): boolean =>
  a.role === b.role &&
  a.eventType === b.eventType &&
  a.partnerGroupId === b.partnerGroupId &&
  a.categoryId === b.categoryId &&
  a.taxId === b.taxId &&
  a.currencyCode === b.currencyCode &&
  a.costCenterId === b.costCenterId &&
  a.priority === b.priority &&
  (costSetOf(a.accountCode) === costSetOf(b.accountCode) || !costSetOf(a.accountCode) || !costSetOf(b.accountCode))

/** Kayıt ve üstleri, en yakından uzağa (döngüye karşı korumalı). */
export function withAncestors(
  id: string | null,
  nodes: ReadonlyArray<{ readonly id: string; readonly parentId: string | null }>
): string[] {
  const parents = new Map(nodes.map((n) => [n.id, n.parentId]))
  const out: string[] = []
  for (let at = id; at && !out.includes(at); at = parents.get(at) ?? null) out.push(at)
  return out
}
