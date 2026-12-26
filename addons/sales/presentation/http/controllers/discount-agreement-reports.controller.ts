/** Satış ve pazarlama · İskonto anlaşmaları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportDiscountAgreements,
  ListDiscountAgreementLinkChoices,
  DiscountAgreementCustomerScopeOptions,
  DiscountAgreementProductScopeOptions,
  type DiscountAgreementDto,
} from '../../../contracts/index.ts'

const PREFIX = 'discount-agreements'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? 'Listede olmayan kayıt') : ''
const YES_NO: readonly Option[] = [{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }]

/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Seçenekli alanların etiketleri */
async function optionsOf(ctx: HttpRequestContext) {
  const [contactsPartnerGroup, contactsPartner, productCategory, productVariant] = await Promise.all([
    readable(() => ctx.queries.ask(ListDiscountAgreementLinkChoices, { source: 'contactsPartnerGroup' })),
    readable(() => ctx.queries.ask(ListDiscountAgreementLinkChoices, { source: 'contactsPartner' })),
    readable(() => ctx.queries.ask(ListDiscountAgreementLinkChoices, { source: 'productCategory' })),
    readable(() => ctx.queries.ask(ListDiscountAgreementLinkChoices, { source: 'productVariant' })),
  ])
  return {
    customerScope: DiscountAgreementCustomerScopeOptions,
    partnerGroupId: contactsPartnerGroup,
    customerId: contactsPartner,
    productScope: DiscountAgreementProductScopeOptions,
    categoryId: productCategory,
    variantId: productVariant,
    stackable: YES_NO,
    active: YES_NO,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: DiscountAgreementDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: 'Kod', listed: true, text: (d) => d.code },
  { label: 'Ad', listed: true, text: (d) => d.name },
  { label: 'Müşteri kapsamı', listed: true, text: (d) => labelOf(o.customerScope, d.customerScope) },
  { label: 'Müşteri grubu', listed: true, text: (d) => labelOf(o.partnerGroupId, d.partnerGroupId) },
  { label: 'Müşteri', listed: true, text: (d) => labelOf(o.customerId, d.customerId) },
  { label: 'Ürün kapsamı', listed: true, text: (d) => labelOf(o.productScope, d.productScope) },
  { label: 'Kategori', listed: false, text: (d) => labelOf(o.categoryId, d.categoryId) },
  { label: 'Ürün', listed: false, text: (d) => labelOf(o.variantId, d.variantId) },
  { label: 'İskonto (%)', listed: false, digits: 0, text: (d) => d.percent },
  { label: 'En az miktar', listed: false, digits: 0, text: (d) => d.minQty ?? '' },
  { label: 'En az satır tutarı', listed: false, digits: 2, text: (d) => d.minAmount ?? '' },
  { label: 'Başlangıç', listed: false, text: (d) => dmy(d.validFrom) },
  { label: 'Bitiş', listed: false, text: (d) => dmy(d.validTo) },
  { label: 'Diğer anlaşmalarla birleşir', listed: false, text: (d) => labelOf(o.stackable, String(d.stackable)) },
  { label: 'Etkin', listed: false, text: (d) => labelOf(o.active, String(d.active)) },
  { label: 'Notlar', listed: false, text: (d) => d.notes },
]

const csvNumber = (v: string) => v.replace('.', ',')
function download(name: string, header: readonly string[], rows: ReadonlyArray<readonly string[]>): HttpResponse {
  return {
    kind: 'download',
    filename: `${name}-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(header, rows),
  }
}
const recordRows = (columns: readonly Column[], records: readonly DiscountAgreementDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportDiscountAgreements, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
