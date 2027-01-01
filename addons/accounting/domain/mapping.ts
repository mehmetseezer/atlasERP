/**
 * Hesap belirleme (Modül Kitapçığı accounting, iş kuralları 4 ve 5): hesap rolleri, varsayılan kurallar ve bir
 * satır için geçerli kuralın seçimi. Saf TypeScript: I/O yok.
 */
import { translated } from '@atlas/kernel'
import { costSetIssue, type CostSet } from './chart.ts'

export const INVOICE_POSTED = 'finance.invoice-posted.v1'
export const PAYMENT_POSTED = 'finance.payment-posted.v1'
export const CASH_ENTRY_POSTED = 'finance.cash-entry-posted.v1'
export const TRANSFER_POSTED = 'finance.bank-transfer-posted.v1'
export const INSTRUMENT_SLIP_POSTED = 'finance.instrument-slip-posted.v1'
export const FX_DIFFERENCE_POSTED = 'finance.fx-difference-posted.v1'
export const FX_REVALUATION_POSTED = 'finance.fx-revaluation-posted.v1'

export const PAYROLL_POSTED = 'payroll.payroll-posted.v1'
export const TERMINATION_CALCULATED = 'payroll.termination-calculated.v1'
export const SEVERANCE_PROVISION_POSTED = 'payroll.severance-provision-posted.v1'
export const STOCK_VALUED = 'stock.valuation-posted.v1'
export const DEPRECIATION_POSTED = 'assets.depreciation-posted.v1'
export const ASSET_DISPOSED = 'assets.disposed.v1'
export const ASSET_REVALUED = 'assets.revalued.v1'
export const EXPENSE_APPROVED = 'hr.expense-approved.v1'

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
const MONEY = [PAYMENT_POSTED, CASH_ENTRY_POSTED, TRANSFER_POSTED, INSTRUMENT_SLIP_POSTED, FX_REVALUATION_POSTED]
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
  events: [INVOICE_POSTED, PAYMENT_POSTED, INSTRUMENT_SLIP_POSTED, FX_DIFFERENCE_POSTED, FX_REVALUATION_POSTED],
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
const counter = (label: string, ...defaults: string[]): RoleInfo => ({
  label,
  events: [CASH_ENTRY_POSTED],
  conditions: ['currency'],
  defaults,
})

/** Kapatma, dönem sonu değerleme ve kur farkı faturası aynı iki hesabı kullanır. */
const fx = (label: string, account: string): RoleInfo => ({
  label,
  events: [INVOICE_POSTED, FX_DIFFERENCE_POSTED, FX_REVALUATION_POSTED],
  conditions: ['currency'],
  defaults: [account],
})

const payroll = (label: string, defaults: readonly string[], conditions: readonly Condition[] = []): RoleInfo => ({
  label,
  events: [PAYROLL_POSTED, TERMINATION_CALCULATED],
  conditions,
  defaults,
})
/** Ücret gideri: 7/A'da masraf merkezinin türüne göre ayrı hesap, 7/B'de tek çeşit hesabı. */
const wages = (label: string, account: string): RoleInfo => ({ ...payroll(label, [account, '791'], ['costCenter']), events: [PAYROLL_POSTED, TERMINATION_CALCULATED, SEVERANCE_PROVISION_POSTED] })
/** Stok fişinin stok dışındaki tarafı; ürün kategorisine göre ayrı hesap verilebilir (ör. mamulün maliyeti 620). */
const stock = (label: string, ...defaults: string[]): RoleInfo => ({ label, events: [STOCK_VALUED], conditions: ['category'], defaults })
/** Amortisman gideri: 7/A'da masraf merkezinin türüne göre ayrı hesap, 7/B'de tek çeşit hesabı. */
const depreciation = (label: string, account: string): RoleInfo => ({
  label,
  events: [DEPRECIATION_POSTED],
  conditions: ['costCenter'],
  defaults: [account, '796'],
})
/** Personel masrafı: 7/A'da masraf merkezinin türüne göre ayrı hesap, 7/B'de çeşitli giderler. */
const staffExpense = (label: string, defaults: readonly string[], conditions: readonly Condition[] = []): RoleInfo => ({ label, events: [EXPENSE_APPROVED], conditions, defaults })
const asset = (label: string, account: string, events: readonly string[] = [ASSET_DISPOSED, ASSET_REVALUED]): RoleInfo => ({
  label,
  events,
  conditions: [],
  defaults: [account],
})

export const ROLES = translated({
  customer: partner('Alıcı', '120'),
  supplier: partner('Satıcı', '320'),
  sales_goods: line('Satış geliri (ticari mal)', ['600']),
  sales_service: line('Satış geliri (hizmet)', ['600']),
  sales_export: line('Yurt dışı satış geliri', ['601']),
  sales_expense: line('Gider yansıtma geliri', ['602']),
  // Kesinleşen elden çıkarma bu alacağı kapatır, kârı ya da zararı yazar (ADR-0034).
  sales_asset: { ...line('Sabit kıymet satışı', ['679']), events: [INVOICE_POSTED, ASSET_DISPOSED] },
  sales_return: line('Satıştan iade', ['610']),
  // Stok hareketleri de bu rolü kullanır: malın girdiği ve çıktığı hesap aynı kalır (ADR-0034).
  purchase_goods: { ...line('Stok (mal alışı ve stok hareketleri)', ['153']), events: [INVOICE_POSTED, STOCK_VALUED] },
  purchase_service: line('Alış (hizmet)', ['770', '793']),
  // Müşteriye satılan hizmet için dışarıdan alınan hizmet (ADR-0075)
  purchase_service_cost: line('Alış (hizmet üretim maliyeti)', ['740', '793']),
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
  // Fişte seçilen karşılık (finance `CashPurposeOptions`): ödeme borcu kapatır, ikinci kez gider yazılmaz (ADR-0071).
  cash_tax: counter('Vergi ödemesi', '360'),
  cash_provisional_tax: counter('Geçici vergi ödemesi', '193'),
  cash_social_security: counter('SGK primi ödemesi', '361'),
  cash_payroll_deduction: counter('Ücretten kesilen icra, BES ve aidatın ödemesi', '369'),
  cash_employee_advance: counter('Personel avansı ödemesi ve iadesi', '196'),
  cash_bank_fee: counter('Banka masrafı', '770', '794'),
  cash_loan_interest: counter('Kredi faizi', '780', '797'),
  cash_interest_income: counter('Faiz geliri', '642'),
  cash_capital: counter('Sermaye ödemesi', '501'),
  cash_owner: counter('Ortaktan alınan ve ortağa ödenen', '331'),
  cash_cash_shortage: counter('Kasa noksanı', '197'),
  cash_cash_surplus: counter('Kasa fazlası', '397'),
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
  payroll_severance_provision: { ...payroll('Kıdem tazminatı karşılığı', ['472']), events: [SEVERANCE_PROVISION_POSTED] },
  fx_gain: fx('Kur farkı geliri', '646'),
  fx_loss: fx('Kur farkı gideri', '656'),
  expense_cost_admin: staffExpense('Personel masrafı (yönetim)', ['770', '794'], ['costCenter']),
  expense_cost_sales: staffExpense('Personel masrafı (satış ve pazarlama)', ['760', '794'], ['costCenter']),
  expense_cost_production: staffExpense('Personel masrafı (üretim)', ['730', '794'], ['costCenter']),
  expense_cost_service: staffExpense('Personel masrafı (hizmet üretimi)', ['740', '794'], ['costCenter']),
  expense_vat: staffExpense('Personel masrafının indirilecek KDV\'si', ['191']),
  // Onayda doğan borcu finansın ödeme fişi kapatır (ADR-0047).
  expense_payable: staffExpense('Personele ödenecek masraf', ['335']),
  stock_cogs: stock('Satılan malın maliyeti', '621'),
  stock_price_variance: stock('Çıkmış malın maliyet farkı', '621'),
  // Navlun ve gümrük bu hesapta toplanır, ithalat dosyası dağıtılınca kapanır (ADR-0051). 159 cari ister, dağıtım fişinin carisi yoktur.
  stock_landed_cost: { ...stock('Dağıtılacak alış masrafı (navlun, gümrük)', '157'), events: [INVOICE_POSTED, STOCK_VALUED] },
  stock_count_surplus: stock('Sayım fazlası', '397'),
  stock_count_shortage: stock('Sayım noksanı', '197'),
  stock_scrap: stock('Fire ve hurda', '659'),
  stock_material: stock('Üretimde kullanılan malzeme', '710', '790'),
  stock_material_applied: stock('Malzeme gideri yansıtması', '711', '799'),
  stock_wip: stock('Üretimdeki yarı mamul', '151'),
  stock_maintenance: stock('Bakımda kullanılan parça', '770', '790'),
  depreciation_admin: depreciation('Amortisman gideri (yönetim)', '770'),
  depreciation_sales: depreciation('Amortisman gideri (satış ve pazarlama)', '760'),
  depreciation_production: depreciation('Amortisman gideri (üretim)', '730'),
  depreciation_service: depreciation('Amortisman gideri (hizmet üretimi)', '740'),
  accumulated_tangible: asset('Birikmiş amortisman (maddi)', '257', [DEPRECIATION_POSTED, ASSET_DISPOSED, ASSET_REVALUED]),
  accumulated_intangible: asset('Birikmiş amortisman (maddi olmayan)', '268', [DEPRECIATION_POSTED, ASSET_DISPOSED, ASSET_REVALUED]),
  asset_land: asset('Arazi ve arsalar', '250'),
  asset_building: asset('Binalar', '252'),
  asset_machinery: asset('Tesis, makine ve cihazlar', '253'),
  asset_vehicle: asset('Taşıtlar', '254'),
  asset_fixture: asset('Demirbaşlar', '255'),
  asset_other_tangible: asset('Diğer maddi duran varlıklar', '256'),
  asset_rights: asset('Haklar', '260'),
  asset_leasehold: asset('Özel maliyetler', '264'),
  asset_other_intangible: asset('Diğer maddi olmayan duran varlıklar', '267'),
  asset_revaluation: asset('Yeniden değerleme artışı', '522'),
  asset_gain: asset('Sabit kıymet satış kârı', '679', [ASSET_DISPOSED]),
  asset_loss: asset('Sabit kıymet satış ve hurda zararı', '689', [ASSET_DISPOSED]),
} as const satisfies Record<string, RoleInfo>)

export type AccountRole = keyof typeof ROLES
export const roleInfo = (role: AccountRole): RoleInfo => ROLES[role]
/** Yalnızca verilen olaylarda geçen roller */
export const rolesOf = (events: readonly string[]): AccountRole[] =>
  (Object.keys(ROLES) as AccountRole[]).filter((r) => roleInfo(r).events.every((e) => events.includes(e)))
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
