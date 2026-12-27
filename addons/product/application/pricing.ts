/**
 * Vergi grupları, satış fiyat listeleri, fiyat bulma, satılabilirlik ve yaşam döngüsü
 * (Modül Kitapçığı product, iş kuralları 6–7, "Durum makinesi").
 */
import { ConflictError, NotFoundError, ValidationError, __, sourceText, translated, decimalText } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  ChangeLifecycle,
  CreatePricelist,
  CreateTaxGroup,
  GenerateInternalBarcode,
  GetPricelist,
  GetPurchasable,
  GetSellable,
  LifecycleChangedV1,
  ListPriceCurrencies,
  ListPricelists,
  ListProductPrices,
  ListProductTaxes,
  ListTaxGroups,
  PriceChangedV1,
  ProductUpdatedV1,
  RemovePricelistItem,
  ResolvePrice,
  SavePricelistItem,
  UpdatePricelist,
  UpdateTaxGroup,
  type AppliesToDto,
  type LifecycleDto,
  type OtvListDto,
  type PricelistDetailDto,
  type PricelistDto,
  type PricelistInput,
  type PricelistItemDto,
  type PricelistItemInput,
  type PurchasableDto,
  type ResolvedPriceDto,
  type SellableDto,
  type TaxGroupDto,
  type TaxGroupInput,
} from '../contracts/index.ts'
import {
  LIFECYCLES,
  add,
  div,
  formatRatio,
  gs1CheckDigit,
  mul,
  parseDecimal,
  ratio,
  type Ratio,
} from '../domain/product.ts'
import { ROUND_STEPS, applyPercent, normalizePercent, PRICE_BASES, type PriceBasis } from '../domain/price-formula.ts'
import { COST_READ, PRICE_MANAGE, PRICE_READ, READ, SETTINGS, UPDATE, opt, type ProductDeps } from './deps.ts'
import { categoryPaths } from './setup.ts'
import { loadTemplate, ratiosOf } from './products.ts'
import { idList, loadSettings } from './settings.ts'
import type { PricelistItemRow, PricelistRow, TaxGroupRow, TemplateRow, VariantRow } from './rows.ts'

export const INTERNAL_BARCODE_SEQUENCE = translated({
  code: 'product.internal-barcode',
  pattern: '{SEQ:9}',
  reset: 'never',
  label: 'İç barkod',
} as const)

export const DATE = /^\d{4}-\d{2}-\d{2}$/
const CODE = /^[A-Z0-9][A-Z0-9._-]{0,29}$/
const APPLIES: readonly AppliesToDto[] = ['all', 'category', 'template', 'variant']
const OTV: readonly OtvListDto[] = ['', 'I', 'II', 'III', 'IV']

/** Tarih aralığına uyar mı; boş sınır açık demektir. */
export const inRange = (date: string, from: string, to: string) => (!from || from <= date) && (!to || date <= to)

function readDates(r: InputReader): { validFrom: string; validTo: string } {
  const validFrom = r.text('validFrom', { pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
  const validTo = r.text('validTo', { pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
  if (validFrom && validTo && validTo < validFrom)
    r.issues.push({ path: 'validTo', message: __('başlangıçtan önce olamaz') })
  return { validFrom, validTo }
}

// --- Vergi grupları --------------------------------------------------------------------------

const toTaxGroup = (g: TaxGroupRow, productCount: number): TaxGroupDto => ({
  id: g.id,
  code: g.code,
  name: g.name,
  saleTaxIds: idList(g.sale_tax_ids),
  purchaseTaxIds: idList(g.purchase_tax_ids),
  otvList: g.otv_list as OtvListDto,
  withholdingCode: g.withholding_code,
  isActive: g.is_active === 1,
  productCount,
  version: g.version,
})

function readTaxGroup(r: InputReader): TaxGroupInput {
  const code = r.text('code', { required: true, max: 30 })?.toUpperCase() ?? ''
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, . - _ (en çok 30)') })
  const otvList = (r.text('otvList') ?? '') as OtvListDto
  if (!OTV.includes(otvList)) r.issues.push({ path: 'otvList', message: __('I, II, III, IV ya da boş') })
  const isActive = r.bool('isActive')
  return {
    code,
    name: r.text('name', { required: true, max: 100 }) ?? '',
    saleTaxIds: r.list('saleTaxIds', { pattern: ID, max: 10 }),
    purchaseTaxIds: r.list('purchaseTaxIds', { pattern: ID, max: 10 }),
    otvList,
    ...opt('withholdingCode', r.text('withholdingCode', { max: 10 })),
    ...(isActive === undefined ? {} : { isActive }),
  }
}

async function checkTaxGroup(deps: ProductDeps, input: TaxGroupInput, selfId?: string): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const same = await deps.t.taxGroups.findOne({ code: input.code })
  if (same && same.id !== selfId) issues.push({ path: 'code', message: __('bu kod başka bir vergi grubunda kullanılıyor') })
  const taxes = new Map((await deps.refs.taxes()).map((t) => [t.id, t]))
  const check = (path: string, ids: readonly string[], direction: 'sale' | 'purchase') => {
    for (const id of ids) {
      const tax = taxes.get(id)
      if (!tax) issues.push({ path, message: __('vergi listesinde yok') })
      else if (tax.scope !== 'both' && tax.scope !== direction)
        issues.push({ path, message: __('{name} {direction} kullanılamaz', { name: tax.name, direction: direction === 'sale' ? __('satışta') : __('alışta') }) })
    }
  }
  check('saleTaxIds', input.saleTaxIds, 'sale')
  check('purchaseTaxIds', input.purchaseTaxIds, 'purchase')
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

// --- Fiyat listeleri -------------------------------------------------------------------------

const toPricelist = (l: PricelistRow, itemCount: number): PricelistDto => ({
  id: l.id,
  code: l.code,
  name: l.name,
  currencyCode: l.currency_code,
  validFrom: l.valid_from,
  validTo: l.valid_to,
  includesTax: l.includes_tax === 1,
  priority: l.priority,
  isDefault: l.is_default === 1,
  isActive: l.is_active === 1,
  itemCount,
  version: l.version,
})

function readPricelist(r: InputReader): PricelistInput {
  const code = r.text('code', { required: true, max: 30 })?.toUpperCase() ?? ''
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, . - _ (en çok 30)') })
  const priority = r.int('priority', { min: 0, max: 999 })
  const flags = { includesTax: r.bool('includesTax'), isDefault: r.bool('isDefault'), isActive: r.bool('isActive') }
  return {
    code,
    name: r.text('name', { required: true, max: 100 }) ?? '',
    currencyCode:
      r.text('currencyCode', { required: true, pattern: /^[A-Z]{3}$/, patternMessage: __('para birimi kodu') }) ?? '',
    ...readDates(r),
    ...(priority !== undefined ? { priority } : {}),
    ...Object.fromEntries(Object.entries(flags).filter(([, v]) => v !== undefined)),
  }
}

/** Hedeflerin okunur adı. */
export async function targetLabels(deps: ProductDeps): Promise<(applies: AppliesToDto, id: string | null) => string> {
  const [categories, templates, variants] = await Promise.all([
    deps.t.categories.find({}),
    deps.t.templates.find({}),
    deps.t.variants.find({}),
  ])
  const paths = categoryPaths(categories)
  const tpl = new Map(templates.map((t) => [t.id, `${t.code} · ${t.name}`]))
  const vnt = new Map(variants.map((v) => [v.id, v.code]))
  return (applies, id) => {
    if (applies === 'all' || !id) return __('Tüm ürünler')
    if (applies === 'category') return paths.get(id) ?? '?'
    if (applies === 'template') return tpl.get(id) ?? '?'
    return vnt.get(id) ?? '?'
  }
}

/** Standart maliyetin para birimi: maliyet formülü yalnızca bu para birimindeki listede kullanılır. */
const LOCAL_CURRENCY = 'TRY'

type FormulaText = (i: PricelistItemRow) => string

/** "Toptan − %10 · 0,05'e yuvarlanır"; maliyet yüzdesi, maliyeti geri hesaplatmamak için izinle görünür. */
function formulaText(lists: readonly PricelistRow[], canCost: boolean): FormulaText {
  const name = new Map(lists.map((l) => [l.id, l.name]))
  return (i) => {
    if (i.basis === 'fixed') return ''
    if (i.basis === 'cost' && !canCost) return __('Maliyetten hesaplanır')
    const source = i.basis === 'cost' ? __('Maliyet') : (name.get(i.base_pricelist_id ?? '') ?? '?')
    const percent = i.percent === '0' ? '' : ` ${i.percent.startsWith('-') ? '−' : '+'} %${decimalText(i.percent.replace('-', ''))}`
    return `${source}${percent}${i.round_to ? __(' · {replace} katına yuvarlanır', { replace: decimalText(i.round_to) }) : ''}`
  }
}

const toItem = (i: PricelistItemRow, label: string, formula: FormulaText): PricelistItemDto => ({
  id: i.id,
  pricelistId: i.pricelist_id,
  appliesTo: i.applies_to,
  targetId: i.target_id,
  targetLabel: label,
  minQty: i.min_qty,
  uomCode: i.uom_code,
  price: i.basis === 'fixed' ? i.price : '',
  basis: i.basis,
  basePricelistId: i.base_pricelist_id,
  formula: formula(i),
  validFrom: i.valid_from,
  validTo: i.valid_to,
})

const ITEM_ORDER: Record<AppliesToDto, number> = { variant: 0, template: 1, category: 2, all: 3 }

/** Fiyat bulma sonucu (saf): verilen listelerde kural 6'ya göre ilk uyan satır. */
export interface PriceContext {
  readonly variantId: string
  readonly templateId: string
  /** Yakından uzağa kategori zinciri */
  readonly categoryIds: readonly string[]
  readonly date: string
  /** Satış birimine göre değil, istenen birimde miktar */
  readonly qty: Ratio
  readonly uom: string
  readonly saleUom: string
  /** Birimlerin stok birimi cinsinden karşılığı */
  readonly ratios: ReadonlyMap<string, Ratio>
  /** Formüllü fiyat için; verilmezse formüllü satır atlanır */
  readonly formula?: {
    readonly lists: ReadonlyMap<string, PricelistRow>
    /** Stok birimi başına standart maliyet; girilmemişse undefined */
    readonly cost: Ratio | undefined
    /** Satış KDV oranı: kaynakla liste arasında KDV dahil/hariç çevrimi */
    readonly vat: Ratio
  }
}

/** Formüllü satırın kendi birimindeki fiyatı; kaynağı fiyatsızsa undefined (satır atlanır). */
function formulaPrice(
  list: PricelistRow,
  item: PricelistItemRow,
  items: readonly PricelistItemRow[],
  c: PriceContext,
  uom: string,
  qty: Ratio
): Ratio | undefined {
  const f = c.formula
  if (!f) return undefined
  const gross = add(ratio(1n, 1n), f.vat)
  let base: Ratio
  let baseGross = false
  if (item.basis === 'cost') {
    if (!f.cost) return undefined
    base = mul(f.cost, c.ratios.get(uom)!)
  } else {
    const source = f.lists.get(item.base_pricelist_id ?? '')
    if (!source || source.is_active !== 1 || source.id === list.id) return undefined
    // Kaynak zinciri kayıtta döngüsüz kurulur; geçilen liste yine de düşürülür.
    const lists = new Map([...f.lists].filter(([id]) => id !== list.id))
    const hit = findPrice([source], items, { ...c, uom, qty, formula: { ...f, lists } })
    if (!hit) return undefined
    base = hit.price
    baseGross = source.includes_tax === 1
  }
  if (baseGross !== (list.includes_tax === 1)) base = baseGross ? div(base, gross) : mul(base, gross)
  return applyPercent(base, item.percent, item.round_to)
}

export function findPrice(
  lists: readonly PricelistRow[],
  items: readonly PricelistItemRow[],
  c: PriceContext
): { list: PricelistRow; item: PricelistItemRow; price: Ratio } | undefined {
  const req = c.ratios.get(c.uom)
  if (!req) return undefined
  const levels: Array<[AppliesToDto, string | null]> = [
    ['variant', c.variantId],
    ['template', c.templateId],
    ...c.categoryIds.map((id) => ['category', id] as [AppliesToDto, string]),
    ['all', null],
  ]
  for (const list of lists) {
    const own = items.filter((i) => i.pricelist_id === list.id && inRange(c.date, i.valid_from, i.valid_to))
    for (const [applies, target] of levels) {
      let best: { item: PricelistItemRow; min: Ratio; unit: Ratio } | undefined
      for (const item of own) {
        if (item.applies_to !== applies || (applies !== 'all' && item.target_id !== target)) continue
        const itemUom = item.uom_code ?? c.saleUom
        const itemRatio = c.ratios.get(itemUom)
        if (!itemRatio) continue
        // İstenen miktar, satırın birimine çevrilir: qty × r(istenen) / r(satır).
        const qtyInItem = div(mul(c.qty, req), itemRatio)
        const min = parseDecimal(item.min_qty) ?? ratio(0n, 1n)
        if (min.n * qtyInItem.d > qtyInItem.n * min.d) continue
        if (best && best.min.n * min.d >= min.n * best.min.d) continue
        const own = item.basis === 'fixed' ? parseDecimal(item.price)! : formulaPrice(list, item, items, c, itemUom, qtyInItem)
        if (!own) continue
        best = { item, min, unit: div(mul(own, req), itemRatio) }
      }
      if (best) return { list, item: best.item, price: best.unit }
    }
  }
  return undefined
}

/** Ürünün tarihteki toplam satış KDV oranı. */
export async function saleVat(deps: ProductDeps, taxIds: readonly string[], date: string): Promise<Ratio> {
  const taxes = await deps.refs.resolveTaxes(taxIds, date, 'sale')
  return taxes
    .filter((x) => x.type === 'vat')
    .reduce((sum, x) => add(sum, ratio(BigInt(x.rate.numerator), BigInt(x.rate.denominator))), ratio(0n, 1n))
}

export const costOf = (t: Pick<TemplateRow, 'standard_cost'>): Ratio | undefined =>
  t.standard_cost === null ? undefined : parseDecimal(t.standard_cost)

/** Satır tutarı ve KDV ayrıştırması (kural 7): satır bazında 2 basamağa yuvarlanır. */
export function lineAmounts(qty: Ratio, price: Ratio, rate: Ratio, includesTax: boolean) {
  const round2 = (r: Ratio) => parseDecimal(formatRatio(r, 2))!
  const one = ratio(1n, 1n)
  const amount = round2(mul(qty, price))
  if (includesTax) {
    const net = round2(div(amount, add(one, rate)))
    return { net, tax: add(amount, ratio(-net.n, net.d)), gross: amount }
  }
  const tax = round2(mul(amount, rate))
  return { net: amount, tax, gross: add(amount, tax) }
}

function readItem(r: InputReader): PricelistItemInput {
  const appliesTo = (r.text('appliesTo', { required: true }) ?? '') as AppliesToDto
  if (appliesTo && !APPLIES.includes(appliesTo)) r.issues.push({ path: 'appliesTo', message: __('geçersiz değer') })
  const targetId = r.text('targetId', { pattern: ID })
  if (appliesTo && appliesTo !== 'all' && !targetId) r.issues.push({ path: 'targetId', message: __('zorunlu') })
  const minRaw = r.text('minQty', { max: 20 }) ?? ''
  const min = minRaw ? parseDecimal(minRaw) : ratio(0n, 1n)
  if (!min || min.n < 0n) r.issues.push({ path: 'minQty', message: __('sıfır ya da pozitif sayı') })
  const basis = (r.text('basis') || 'fixed') as PriceBasis
  if (!PRICE_BASES.includes(basis)) r.issues.push({ path: 'basis', message: __('geçersiz değer') })
  const fixed = basis === 'fixed'
  const basePricelistId = r.text('basePricelistId', { pattern: ID })
  if (basis === 'list' && !basePricelistId) r.issues.push({ path: 'basePricelistId', message: __('zorunlu') })
  const percentRaw = r.text('percent', { max: 12 }) ?? ''
  const percent = percentRaw ? normalizePercent(percentRaw) : '0'
  if (!fixed && percent === undefined)
    r.issues.push({ path: 'percent', message: __('−100 ile 1000 arasında, en çok 4 ondalık') })
  const roundTo = r.text('roundTo') ?? ''
  if (!(ROUND_STEPS as readonly string[]).includes(roundTo)) r.issues.push({ path: 'roundTo', message: __('geçersiz değer') })
  const priceRaw = fixed ? (r.text('price', { required: true, max: 20 }) ?? '') : ''
  const price = priceRaw ? parseDecimal(priceRaw, 4) : undefined
  if (priceRaw && (!price || price.n < 0n)) r.issues.push({ path: 'price', message: __('sayı (en çok 4 ondalık)') })
  return {
    pricelistId: r.text('pricelistId', { required: true, pattern: ID }) ?? '',
    ...opt('id', r.text('id', { pattern: ID })),
    appliesTo,
    ...(appliesTo !== 'all' && targetId ? { targetId } : {}),
    minQty: min ? formatRatio(min, 6).replace(/\.?0+$/, '') || '0' : '0',
    ...opt('uomCode', r.text('uomCode', { pattern: /^[A-Z0-9]{1,3}$/, patternMessage: __('birim kodu') })),
    price: price ? formatRatio(price, 4) : '0',
    basis,
    ...(basis === 'list' && basePricelistId ? { basePricelistId } : {}),
    ...(fixed ? {} : { percent: percent ?? '0', roundTo }),
    ...readDates(r),
  }
}

export async function notifyPrice(deps: ProductDeps, ctx: HandlerContext, list: PricelistRow, text: string) {
  const users = idList((await loadSettings(deps)).price_notify_user_ids)
  if (users.length === 0) return
  await ctx.notifications.notify(users, {
    kind: 'product.price-changed',
    title: sourceText('Fiyat değişti: {name}', { name: list.name }),
    body: text,
    link: `/product/pricelists/${list.id}`,
    resource: { type: 'product.pricelist', id: list.id },
  })
}

// --- Satılabilirlik ve yaşam döngüsü -----------------------------------------------------------

const LIFECYCLE_TEXT: Record<LifecycleDto, string> = translated({
  draft: 'taslak',
  active: 'etkin',
  phase_out: 'satıştan kalkıyor',
  obsolete: 'kullanım dışı',
})

/** İzin verilen geçişler ("Durum makinesi"); satıştan kalkan ürün yeniden etkinleştirilebilir. */
export const TRANSITIONS: Record<LifecycleDto, readonly LifecycleDto[]> = {
  draft: ['active'],
  active: ['phase_out'],
  phase_out: ['active', 'obsolete'],
  obsolete: [],
}

async function variantWithTemplate(deps: ProductDeps, variantId: string): Promise<[TemplateRow, VariantRow]> {
  const v = await deps.t.variants.findOne({ id: variantId })
  if (!v) throw new NotFoundError(__('Ürün bulunamadı.'))
  return [await loadTemplate(deps, v.template_id), v]
}

async function taxIdsOf(deps: ProductDeps, t: TemplateRow, field: 'sale_tax_ids' | 'purchase_tax_ids') {
  const group = t.tax_group_id ? await deps.t.taxGroups.findOne({ id: t.tax_group_id }) : undefined
  return group ? idList(group[field]) : []
}

export function unavailable(t: TemplateRow, v: VariantRow): string {
  if (t.is_active !== 1 || v.is_active !== 1) return __('Ürün pasif.')
  if (t.lifecycle === 'draft' || t.lifecycle === 'obsolete')
    return __('Ürün {lifecycle}; yeni belgede seçilemez.', { lifecycle: LIFECYCLE_TEXT[t.lifecycle] })
  return ''
}

/** Ürünün kategori zinciri, yakından uzağa. */
async function categoryChain(deps: ProductDeps, categoryId: string | null): Promise<string[]> {
  if (!categoryId) return []
  const byId = new Map((await deps.t.categories.find({})).map((c) => [c.id, c]))
  const chain: string[] = []
  for (let at: string | null = categoryId; at && !chain.includes(at); at = byId.get(at)?.parent_id ?? null)
    chain.push(at)
  return chain
}

// --- İşleyiciler -----------------------------------------------------------------------------

export function pricingQueryHandlers(deps: ProductDeps) {
  const taxGroups: QueryHandlerRegistration<{ includeInactive?: boolean }, TaxGroupDto[]> = {
    query: ListTaxGroups,
    access: READ,
    async handle(input) {
      const [rows, templates] = await Promise.all([
        deps.t.taxGroups.find({}, { orderBy: [['code', 'asc']] }),
        deps.t.templates.find({}),
      ])
      return rows
        .filter((g) => input?.includeInactive || g.is_active === 1)
        .map((g) => toTaxGroup(g, templates.filter((t) => t.tax_group_id === g.id).length))
    },
  }

  const taxes: QueryHandlerRegistration<
    Record<string, never>,
    Array<{ id: string; name: string; type: string; scope: string; rateText: string }>
  > = {
    query: ListProductTaxes,
    access: READ,
    async handle() {
      return (await deps.refs.taxes())
        .filter((t) => t.isActive)
        .map((t) => ({ id: t.id, name: t.name, type: t.type, scope: t.scope, rateText: t.rateText }))
    },
  }

  const lists: QueryHandlerRegistration<{ includeInactive?: boolean }, PricelistDto[]> = {
    query: ListPricelists,
    access: PRICE_READ,
    async handle(input) {
      const [rows, items] = await Promise.all([deps.t.pricelists.find({}), deps.t.items.find({})])
      return rows
        .filter((l) => input?.includeInactive || l.is_active === 1)
        .sort((a, b) => a.priority - b.priority || a.code.localeCompare(b.code, 'tr'))
        .map((l) => toPricelist(l, items.filter((i) => i.pricelist_id === l.id).length))
    },
  }

  const currencies: QueryHandlerRegistration<Record<string, never>, string[]> = {
    query: ListPriceCurrencies,
    access: PRICE_READ,
    handle: async () => [...(await deps.refs.currencies())],
  }

  const getList: QueryHandlerRegistration<{ id: string }, PricelistDetailDto> = {
    query: GetPricelist,
    access: PRICE_READ,
    async handle(input, ctx) {
      const list = await deps.t.pricelists.findOne({ id: String(input?.id ?? '') })
      if (!list) throw new NotFoundError(__('Fiyat listesi bulunamadı.'))
      const [items, label] = await Promise.all([deps.t.items.find({ pricelist_id: list.id }), targetLabels(deps)])
      const formula = formulaText(await deps.t.pricelists.find({}), await ctx.can(COST_READ))
      return {
        ...toPricelist(list, items.length),
        items: items
          .map((i) => toItem(i, label(i.applies_to, i.target_id), formula))
          .sort(
            (a, b) =>
              ITEM_ORDER[a.appliesTo] - ITEM_ORDER[b.appliesTo] ||
              a.targetLabel.localeCompare(b.targetLabel, 'tr') ||
              Number(a.minQty) - Number(b.minQty)
          ),
      }
    },
  }

  const productPrices: QueryHandlerRegistration<
    { templateId: string },
    Array<PricelistItemDto & { pricelistName: string; currencyCode: string; includesTax: boolean }>
  > = {
    query: ListProductPrices,
    access: PRICE_READ,
    async handle(input, ctx) {
      const t = await loadTemplate(deps, String(input?.templateId ?? ''))
      const variantIds = new Set((await deps.t.variants.find({ template_id: t.id })).map((v) => v.id))
      const [items, lists, label] = await Promise.all([
        deps.t.items.find({}),
        deps.t.pricelists.find({}),
        targetLabels(deps),
      ])
      const byId = new Map(lists.map((l) => [l.id, l]))
      const formula = formulaText(lists, await ctx.can(COST_READ))
      return items
        .filter(
          (i) =>
            (i.applies_to === 'template' && i.target_id === t.id) ||
            (i.applies_to === 'variant' && i.target_id !== null && variantIds.has(i.target_id))
        )
        .map((i) => {
          const list = byId.get(i.pricelist_id)!
          return {
            ...toItem(i, label(i.applies_to, i.target_id), formula),
            pricelistName: list.name,
            currencyCode: list.currency_code,
            includesTax: list.includes_tax === 1,
          }
        })
        .sort((a, b) => a.pricelistName.localeCompare(b.pricelistName, 'tr') || Number(a.minQty) - Number(b.minQty))
    },
  }

  const resolve: QueryHandlerRegistration<
    { variantId: string; qty: string; uom?: string; date: string; pricelistId?: string; currency?: string },
    ResolvedPriceDto
  > = {
    query: ResolvePrice,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const qty = r.text('qty', { required: true, max: 24 }) ?? ''
      const q = qty ? parseDecimal(qty) : undefined
      if (qty && (!q || q.n <= 0n)) r.issues.push({ path: 'qty', message: __('pozitif sayı') })
      const uom = r.text('uom', { pattern: /^[A-Z0-9]{1,3}$/ })
      const date = r.text('date', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const pricelistId = r.text('pricelistId', { pattern: ID })
      const currency = r.text('currency', { pattern: /^[A-Z]{3}$/ })
      r.done()
      return {
        variantId,
        qty,
        date,
        ...opt('uom', uom),
        ...opt('pricelistId', pricelistId),
        ...opt('currency', currency),
      }
    },
    async handle(input) {
      const [t, v] = await variantWithTemplate(deps, input.variantId)
      const uom = input.uom ?? t.sale_uom_code
      const ratios = await ratiosOf(deps, t)
      if (!ratios.has(uom))
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'uom', message: __('bu ürün için birim çevrimi tanımlı değil') },
        ])
      const all = (await deps.t.pricelists.find({ is_active: 1 })).sort((a, b) => a.priority - b.priority)
      let lists: PricelistRow[]
      if (input.pricelistId) {
        const one = all.find((l) => l.id === input.pricelistId)
        if (!one) throw new NotFoundError(__('Fiyat listesi bulunamadı.'))
        lists = [one]
      } else {
        lists = all.filter(
          (l) =>
            inRange(input.date, l.valid_from, l.valid_to) && (!input.currency || l.currency_code === input.currency)
        )
        // Bulunamazsa ürünün varsayılan satış fiyatı: varsayılan liste en sona.
        const fallback = all.find((l) => l.is_default === 1)
        if (fallback && !lists.includes(fallback)) lists.push(fallback)
      }
      const qty = parseDecimal(input.qty)!
      // KDV oranı: vergi grubundaki satış KDV'leri, belge tarihindeki oranla.
      const rate = await saleVat(deps, await taxIdsOf(deps, t, 'sale_tax_ids'), input.date)
      const hit = findPrice(lists, await deps.t.items.find({}), {
        variantId: v.id,
        templateId: t.id,
        categoryIds: await categoryChain(deps, t.category_id),
        date: input.date,
        qty,
        uom,
        saleUom: t.sale_uom_code,
        ratios,
        formula: { lists: new Map(all.map((l) => [l.id, l])), cost: costOf(t), vat: rate },
      })
      const zero = { net: '0.00', tax: '0.00', gross: '0.00', taxRate: '0' }
      if (!hit)
        return {
          found: false,
          price: '0.0000',
          currencyCode: input.currency ?? '',
          includesTax: false,
          pricelistId: null,
          itemId: null,
          uomCode: uom,
          line: zero,
        }
      const line = lineAmounts(qty, hit.price, rate, hit.list.includes_tax === 1)
      return {
        found: true,
        price: formatRatio(hit.price, 4),
        currencyCode: hit.list.currency_code,
        includesTax: hit.list.includes_tax === 1,
        pricelistId: hit.list.id,
        itemId: hit.item.id,
        uomCode: uom,
        line: {
          net: formatRatio(line.net, 2),
          tax: formatRatio(line.tax, 2),
          gross: formatRatio(line.gross, 2),
          taxRate: formatRatio(rate, 4).replace(/\.?0+$/, ''),
        },
      }
    },
  }

  const sellable: QueryHandlerRegistration<{ variantId: string; date?: string }, SellableDto> = {
    query: GetSellable,
    access: READ,
    async handle(input) {
      const [t, v] = await variantWithTemplate(deps, String(input?.variantId ?? ''))
      const reason = unavailable(t, v) || (t.can_be_sold === 1 ? '' : __('Ürün satılabilir olarak işaretli değil.'))
      return {
        sellable: reason === '',
        reason,
        saleUomCode: t.sale_uom_code,
        taxGroupId: t.tax_group_id,
        saleTaxIds: await taxIdsOf(deps, t, 'sale_tax_ids'),
        withholdingCode: t.tax_group_id
          ? ((await deps.t.taxGroups.findOne({ id: t.tax_group_id }))?.withholding_code ?? '')
          : '',
      }
    },
  }

  const purchasable: QueryHandlerRegistration<{ variantId: string }, PurchasableDto> = {
    query: GetPurchasable,
    access: READ,
    async handle(input) {
      const [t, v] = await variantWithTemplate(deps, String(input?.variantId ?? ''))
      const settings = await loadSettings(deps)
      const reason =
        unavailable(t, v) ||
        (t.can_be_purchased === 1 ? '' : __('Ürün satın alınabilir olarak işaretli değil.')) ||
        (t.lifecycle === 'phase_out' && settings.phase_out_purchase === 'block'
          ? __('Ürün satıştan kalkıyor; ürün ayarlarına göre satın alınamaz.')
          : '')
      return {
        purchasable: reason === '',
        reason,
        purchaseUomCode: t.purchase_uom_code,
        taxGroupId: t.tax_group_id,
        purchaseTaxIds: await taxIdsOf(deps, t, 'purchase_tax_ids'),
      }
    },
  }

  return [taxGroups, taxes, lists, currencies, getList, productPrices, resolve, sellable, purchasable]
}

export function pricingCommandHandlers(deps: ProductDeps) {
  const createTaxGroup: CommandHandlerRegistration<TaxGroupInput, TaxGroupDto> = {
    command: CreateTaxGroup,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const value = readTaxGroup(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await checkTaxGroup(deps, input)
      const now = ctx.now().toISOString()
      const row: TaxGroupRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code: input.code,
        name: input.name,
        sale_tax_ids: input.saleTaxIds.join(','),
        purchase_tax_ids: input.purchaseTaxIds.join(','),
        otv_list: input.otvList ?? '',
        withholding_code: input.withholdingCode ?? '',
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.taxGroups.insert(row)
      ctx.audit.resource('product.tax-group', row.id)
      return toTaxGroup(row, 0)
    },
  }

  const updateTaxGroup: CommandHandlerRegistration<TaxGroupInput & { id: string; version: number }, TaxGroupDto> = {
    command: UpdateTaxGroup,
    access: SETTINGS,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTaxGroup(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.t.taxGroups.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Vergi grubu bulunamadı.'))
      await checkTaxGroup(deps, input, before.id)
      const patch = {
        code: input.code,
        name: input.name,
        sale_tax_ids: input.saleTaxIds.join(','),
        purchase_tax_ids: input.purchaseTaxIds.join(','),
        otv_list: input.otvList ?? '',
        withholding_code: input.withholdingCode ?? '',
        is_active: (input.isActive ?? before.is_active === 1) ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.t.taxGroups.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource('product.tax-group', before.id)
      const count = await deps.t.templates.count({ tax_group_id: before.id })
      return toTaxGroup({ ...before, ...patch, version }, count)
    },
  }

  async function checkList(input: PricelistInput, selfId?: string) {
    const issues: Array<{ path: string; message: string }> = []
    const same = await deps.t.pricelists.findOne({ code: input.code })
    if (same && same.id !== selfId) issues.push({ path: 'code', message: __('bu kod başka bir listede kullanılıyor') })
    if (!(await deps.refs.currencies()).includes(input.currencyCode))
      issues.push({ path: 'currencyCode', message: __('listede yok') })
    if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  }

  /** Tek varsayılan liste. */
  async function clearDefault(keep: string) {
    for (const l of await deps.t.pricelists.find({ is_default: 1 }))
      if (l.id !== keep) await deps.t.pricelists.update({ id: l.id }, { is_default: 0 })
  }

  const createList: CommandHandlerRegistration<PricelistInput, PricelistDto> = {
    command: CreatePricelist,
    access: PRICE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const value = readPricelist(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await checkList(input)
      const now = ctx.now().toISOString()
      const row: PricelistRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code: input.code,
        name: input.name,
        currency_code: input.currencyCode,
        type: 'sale',
        valid_from: input.validFrom ?? '',
        valid_to: input.validTo ?? '',
        includes_tax: input.includesTax ? 1 : 0,
        priority: input.priority ?? 10,
        is_default: input.isDefault ? 1 : 0,
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.pricelists.insert(row)
      if (row.is_default) await clearDefault(row.id)
      ctx.audit.resource('product.pricelist', row.id)
      return toPricelist(row, 0)
    },
  }

  const updateList: CommandHandlerRegistration<PricelistInput & { id: string; version: number }, PricelistDto> = {
    command: UpdatePricelist,
    access: PRICE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readPricelist(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.t.pricelists.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Fiyat listesi bulunamadı.'))
      await checkList(input, before.id)
      if (input.currencyCode !== before.currency_code) {
        const linked = (await deps.t.items.find({})).some(
          (i) => (i.pricelist_id === before.id && i.basis !== 'fixed') || i.base_pricelist_id === before.id
        )
        if (linked)
          throw new ValidationError(__('Geçersiz girdi'), [
            { path: 'currencyCode', message: __('formüllü fiyatlar bu listeye bağlı; önce o satırları kaldırın') },
          ])
      }
      const patch = {
        code: input.code,
        name: input.name,
        currency_code: input.currencyCode,
        valid_from: input.validFrom ?? '',
        valid_to: input.validTo ?? '',
        includes_tax: input.includesTax ? 1 : 0,
        priority: input.priority ?? before.priority,
        is_default: input.isDefault ? 1 : 0,
        is_active: (input.isActive ?? before.is_active === 1) ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.t.pricelists.updateVersioned({ id: before.id }, input.version, patch)
      if (patch.is_default) await clearDefault(before.id)
      ctx.audit.resource('product.pricelist', before.id)
      return toPricelist({ ...before, ...patch, version }, await deps.t.items.count({ pricelist_id: before.id }))
    },
  }

  const saveItem: CommandHandlerRegistration<PricelistItemInput, PricelistItemDto> = {
    command: SavePricelistItem,
    access: PRICE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const value = readItem(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const list = await deps.t.pricelists.lockForUpdate({ id: input.pricelistId })
      if (!list) throw new NotFoundError(__('Fiyat listesi bulunamadı.'))
      const before = input.id ? await deps.t.items.findOne({ id: input.id, pricelist_id: list.id }) : undefined
      if (input.id && !before) throw new NotFoundError(__('Fiyat satırı bulunamadı.'))
      const issues: Array<{ path: string; message: string }> = []
      const target = input.targetId ?? null
      let template: TemplateRow | undefined
      if (input.appliesTo === 'category' && !(await deps.t.categories.findOne({ id: target! })))
        issues.push({ path: 'targetId', message: __('kategori bulunamadı') })
      if (input.appliesTo === 'template') {
        template = await deps.t.templates.findOne({ id: target! })
        if (!template) issues.push({ path: 'targetId', message: __('ürün bulunamadı') })
      }
      if (input.appliesTo === 'variant') {
        const v = await deps.t.variants.findOne({ id: target! })
        template = v ? await deps.t.templates.findOne({ id: v.template_id }) : undefined
        if (!v) issues.push({ path: 'targetId', message: __('varyant bulunamadı') })
      }
      if (input.uomCode) {
        if (template) {
          if (!(await ratiosOf(deps, template)).has(input.uomCode))
            issues.push({ path: 'uomCode', message: __('bu ürün için çevrimi tanımlı bir birim seçin') })
        } else if (!(await deps.units.list()).some((u) => u.code === input.uomCode))
          issues.push({ path: 'uomCode', message: __('birim listesinde yok') })
      }
      const lists = await deps.t.pricelists.find({})
      const canCost = await ctx.can(COST_READ)
      if (input.basis === 'cost') {
        if (!canCost) issues.push({ path: 'basis', message: __('maliyet görme yetkiniz yok') })
        if (list.currency_code !== LOCAL_CURRENCY)
          issues.push({ path: 'basis', message: __('maliyet {LOCAL_CURRENCY} tutulur; bu listenin para birimi {currency_code}', { LOCAL_CURRENCY, currency_code: list.currency_code }) })
      }
      if (input.basis === 'list') {
        const source = lists.find((l) => l.id === input.basePricelistId)
        const links = (await deps.t.items.find({ basis: 'list' })).filter((i) => i.id !== before?.id)
        const reaches = (from: string, seen: Set<string>): boolean =>
          from === list.id ||
          (!seen.has(from) &&
            links.some((i) => i.pricelist_id === from && i.base_pricelist_id && reaches(i.base_pricelist_id, new Set([...seen, from]))))
        if (!source) issues.push({ path: 'basePricelistId', message: __('fiyat listesi bulunamadı') })
        else if (source.currency_code !== list.currency_code)
          issues.push({ path: 'basePricelistId', message: __('para birimi aynı olmalı ({currency_code})', { currency_code: list.currency_code }) })
        else if (reaches(source.id, new Set()))
          issues.push({ path: 'basePricelistId', message: __('bu liste fiyatını yine bu listeden alıyor') })
      }
      const twin = (await deps.t.items.find({ pricelist_id: list.id })).find(
        (i) =>
          i.id !== before?.id &&
          i.applies_to === input.appliesTo &&
          i.target_id === target &&
          i.min_qty === input.minQty &&
          i.uom_code === (input.uomCode ?? null) &&
          i.valid_from === (input.validFrom ?? '') &&
          i.valid_to === (input.validTo ?? '')
      )
      if (twin) issues.push({ path: 'minQty', message: __('aynı hedef, miktar ve tarihle bir satır var') })
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const now = ctx.now().toISOString()
      const row: PricelistItemRow = {
        id: before?.id ?? ctx.newId(),
        company_id: ctx.companyId!,
        pricelist_id: list.id,
        applies_to: input.appliesTo,
        target_id: target,
        min_qty: input.minQty ?? '0',
        uom_code: input.uomCode ?? null,
        price: input.price ?? '0',
        basis: input.basis ?? 'fixed',
        base_pricelist_id: input.basePricelistId ?? null,
        percent: input.percent ?? '0',
        round_to: input.roundTo ?? '',
        valid_from: input.validFrom ?? '',
        valid_to: input.validTo ?? '',
        created_at: before?.created_at ?? now,
        updated_at: now,
      }
      if (before) await deps.t.items.update({ id: before.id }, row)
      else await deps.t.items.insert(row)
      const label = (await targetLabels(deps))(row.applies_to, row.target_id)
      const formula = formulaText(lists, true)
      // Bildirim ve denetim kaydı izne bakmaz: maliyet yüzdesi oraya yazılmaz.
      const shown = formulaText(lists, false)
      const priceText = (i: PricelistItemRow) => shown(i) || `${i.price} ${list.currency_code}`
      if (!before || priceText(before) !== priceText(row) || before.percent !== row.percent) {
        ctx.publish(
          PriceChangedV1,
          {
            pricelistId: list.id,
            itemId: row.id,
            appliesTo: row.applies_to,
            targetId: row.target_id,
            oldPrice: before?.basis === 'fixed' ? before.price : null,
            newPrice: row.basis === 'fixed' ? row.price : null,
            ...(row.basis === 'fixed' ? {} : { basis: row.basis }),
            validFrom: row.valid_from,
            validTo: row.valid_to,
          },
          { aggregateId: list.id }
        )
        await notifyPrice(
          deps,
          ctx,
          list,
          `${label}: ${before ? `${priceText(before)} → ` : ''}${priceText(row)}`
        )
      }
      ctx.audit.resource('product.pricelist', list.id, {
        [`item.${row.id}`]: { before: before ? priceText(before) : null, after: priceText(row) },
      })
      return toItem(row, label, canCost ? formula : shown)
    },
  }

  const removeItem: CommandHandlerRegistration<{ id: string }, void> = {
    command: RemovePricelistItem,
    access: PRICE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const item = await deps.t.items.findOne({ id: input.id })
      if (!item) throw new NotFoundError(__('Fiyat satırı bulunamadı.'))
      const list = (await deps.t.pricelists.lockForUpdate({ id: item.pricelist_id }))!
      await deps.t.items.delete({ id: item.id })
      ctx.publish(
        PriceChangedV1,
        {
          pricelistId: list.id,
          itemId: item.id,
          appliesTo: item.applies_to,
          targetId: item.target_id,
          oldPrice: item.basis === 'fixed' ? item.price : null,
          newPrice: null,
          validFrom: item.valid_from,
          validTo: item.valid_to,
        },
        { aggregateId: list.id }
      )
      ctx.audit.resource('product.pricelist', list.id, { [`item.${item.id}`]: { before: item.basis === 'fixed' ? item.price : sourceText('formül'), after: null } })
    },
  }

  const lifecycle: CommandHandlerRegistration<
    { id: string; version: number; to: LifecycleDto },
    { lifecycle: LifecycleDto; version: number }
  > = {
    command: ChangeLifecycle,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const to = (r.text('to', { required: true }) ?? '') as LifecycleDto
      if (to && !LIFECYCLES.includes(to)) r.issues.push({ path: 'to', message: __('geçersiz değer') })
      r.done()
      return { id, version, to }
    },
    async handle(input, ctx) {
      const t = await loadTemplate(deps, input.id, true)
      if (!TRANSITIONS[t.lifecycle].includes(input.to))
        throw new ConflictError(
          __('Ürün "{lifecycle}" durumundan "{to}" durumuna geçemez.', { lifecycle: LIFECYCLE_TEXT[t.lifecycle], to: LIFECYCLE_TEXT[input.to] })
        )
      const version = await deps.t.templates.updateVersioned({ id: t.id }, input.version, {
        lifecycle: input.to,
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource('product.template', t.id, { lifecycle: { before: t.lifecycle, after: input.to } })
      ctx.publish(LifecycleChangedV1, { templateId: t.id, from: t.lifecycle, to: input.to }, { aggregateId: t.id })
      if (input.to === 'obsolete') {
        const users = idList((await loadSettings(deps)).obsolete_notify_user_ids)
        if (users.length)
          await ctx.notifications.notify(users, {
            kind: 'product.obsolete',
            title: sourceText('Kullanım dışı: {code} · {name}', { code: t.code, name: t.name }),
            body: sourceText('Ürün yeni satış ve satın alma belgelerinde seçilemez.'),
            link: `/product/products/${t.id}`,
            resource: { type: 'product.template', id: t.id },
          })
      }
      return { lifecycle: input.to, version }
    },
  }

  const internalBarcode: CommandHandlerRegistration<{ variantId: string }, { barcode: string }> = {
    command: GenerateInternalBarcode,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { variantId }
    },
    async handle(input, ctx) {
      const v = await deps.t.variants.findOne({ id: input.variantId })
      if (!v) throw new NotFoundError(__('Varyant bulunamadı.'))
      const t = await loadTemplate(deps, v.template_id, true)
      const prefix = (await loadSettings(deps)).internal_barcode_prefix
      // Mağaza içi aralık (2xx) + 9 haneli sıra + EAN-13 kontrol hanesi; doluysa sonraki sıra.
      let barcode = ''
      for (let attempt = 0; attempt < 20 && !barcode; attempt++) {
        const seq = (await ctx.sequences.next(INTERNAL_BARCODE_SEQUENCE.code))
          .replace(/\D/g, '')
          .slice(-9)
          .padStart(9, '0')
        const body = `${prefix}${seq}`
        const candidate = `${body}${gs1CheckDigit(body)}`
        if (!(await deps.t.barcodes.findOne({ barcode: candidate }))) barcode = candidate
      }
      if (!barcode) throw new ConflictError(__('Boş iç barkod bulunamadı; ürün ayarlarındaki öneki değiştirin.'))
      const first = (await deps.t.barcodes.count({ variant_id: v.id })) === 0
      await deps.t.barcodes.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        variant_id: v.id,
        barcode,
        type: 'internal',
        uom_code: null,
        qty: '1',
        is_primary: first ? 1 : 0,
        created_at: ctx.now().toISOString(),
      })
      await deps.t.templates.update({ id: t.id }, { updated_at: ctx.now().toISOString(), version: t.version + 1 })
      ctx.publish(ProductUpdatedV1, { templateId: t.id, variantId: v.id, changed: ['barcodes'] }, { aggregateId: t.id })
      ctx.audit.resource('product.template', t.id, { barcode: { before: null, after: barcode } })
      return { barcode }
    },
  }

  return [createTaxGroup, updateTaxGroup, createList, updateList, saveItem, removeItem, lifecycle, internalBarcode]
}
