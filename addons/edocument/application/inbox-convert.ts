/**
 * Gelen belgenin kayda dönüştürülmesi (iş kuralı 12): e-Faturadan taslak alış faturası, e-İrsaliyeden mal kabul emri;
 * ya da belgenin var olan taslağa / bekleyen kabule bağlanması. Kayıt açma yetkisi finansta ve stokta denetlenir.
 */
import { AuthorizationError, ConflictError, DomainError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ConvertInbox,
  GetInboxConversion,
  type DocumentContentDto,
  type DocumentLineDto,
  type InboxConversionDto,
  type InboxDetailDto,
  type InboxResponseLineDto,
} from '../contracts/index.ts'
import { itemKey, priceLine, rounded, samePercent, scaled } from '../domain/bill-lines.ts'
import { readUbl } from '../domain/ubl-reader.ts'
import { INBOX_RESOURCE, failOn, readId, readRef, today, validator, type EDocumentDeps, type Ref } from './deps.ts'
import { RespondInboxJob } from './job-definitions.ts'
import { INBOX_CONVERT, acceptance, inboxContent, inboxDetail, liveTarget, loadInbox } from './inbox.ts'
import type { BillLine, CatalogProduct } from './ports/targets.ts'
import type { InboxRow } from './rows.ts'

const VAT = '0015'
const dmy = (date: string) => date.split('-').reverse().join('.')

function blockerOf(deps: EDocumentDeps, r: InboxRow, converted: boolean): string {
  if (converted) return __('Bu belge zaten kayda dönüştürüldü.')
  if (r.response === 'rejected') return __('Reddedilen belge kayda dönüştürülmez.')
  if (r.status === 'ignored') return __('Belge yok sayıldı; önce geri alın.')
  if (r.kind === 'eirsaliye') return deps.stock.installed() ? '' : __('Mal kabul için Stok modülü açık olmalı.')
  // Müşterinin düzenlediği iade alış değil satış iadesidir; hangi satışın iadesi olduğunu kullanıcı bilir.
  if (r.document_type === 'IADE' || r.document_type === 'TEVKIFATIADE')
    return __('Bu belge müşterinin iade faturasıdır. Finansta asıl satış faturasından iade faturası açıp bu belgenin numarasını girin, sonra belgeyi yok sayın.')
  return ''
}

/** Satırın ürünü: önceki eşleşme, bizim ürün kodumuz, barkod, aynı kod; sonuncusu aynı ad. */
async function matchLines(
  deps: EDocumentDeps,
  partnerId: string | undefined,
  lines: readonly DocumentLineDto[],
  products: readonly CatalogProduct[]
): Promise<Map<string, string>> {
  const known = new Map(partnerId ? (await deps.t.itemMatches.find({ partner_id: partnerId })).map((m) => [m.item_key, m.variant_id]) : [])
  const ids = new Set(products.map((p) => p.id))
  const lower = (t: string) => t.trim().toLocaleLowerCase('tr-TR')
  const byCode = new Map(products.map((p) => [lower(p.code), p.id]))
  const names = new Map<string, string>()
  // Aynı adlı iki ürün varsa ad ayırt etmez.
  for (const p of products) names.set(lower(p.name), names.has(lower(p.name)) ? '' : p.id)
  const out = new Map<string, string>()
  for (const l of lines) {
    const before = known.get(itemKey(l))
    const found =
      (before && ids.has(before) ? before : undefined) ??
      (l.buyerCode ? byCode.get(lower(l.buyerCode)) : undefined) ??
      (l.barcode ? await deps.catalog.byBarcode(l.barcode) : undefined) ??
      (l.sellerCode ? byCode.get(lower(l.sellerCode)) : undefined) ??
      names.get(lower(l.name))
    if (found) out.set(l.no, found)
  }
  return out
}

/** GİB listesinde "adet" iki kodla geçer; tanınmayan birim adet sayılmaz, uyarıyla bırakılır. */
const unitOf = (code: string, units: ReadonlySet<string>): string => (units.has(code) ? code : code === 'NIU' && units.has('C62') ? 'C62' : '')

async function billLines(
  deps: EDocumentDeps,
  d: DocumentContentDto,
  variants: ReadonlyMap<string, string>
): Promise<{ lines: BillLine[]; warnings: string[] }> {
  const [taxes, units, exemptions, withholdings] = await Promise.all([
    deps.inboxRefs.taxes(d.issueDate),
    deps.inboxRefs.units(),
    deps.refs.exemptions(),
    deps.refs.withholdings(),
  ])
  const warnings = new Set<string>()
  const lines = d.lines.map((l): BillLine => {
    const variantId = variants.get(l.no)
    // Vergi satırda yazmayabilir; belgede tek KDV oranı varsa satırlar onu taşır.
    const vatOnly = d.taxes.filter((t) => t.code === VAT)
    const lineTaxes = l.taxes.length ? l.taxes : vatOnly.length === 1 && d.taxes.length === 1 ? vatOnly : []
    const taxIds: string[] = []
    let exemptionCode = ''
    for (const t of lineTaxes) {
      const free = !/[1-9]/.test(t.amount) && t.exemptionCode !== ''
      const match = taxes.find((x) => x.gibCode === (t.code || VAT) && samePercent(free ? '0' : t.percent, x.rate))
      if (match) taxIds.push(match.id)
      else if (/[1-9]/.test(t.amount)) warnings.add(__('{code} %{percent} vergi tanımlarında yok; faturada elle seçin.', { code: t.name || t.code, percent: t.percent }))
      if (free && exemptions.has(t.exemptionCode)) exemptionCode = t.exemptionCode
    }
    const withheld = l.withholdings[0]?.code ?? ''
    if (withheld && !withholdings.has(withheld)) warnings.add(__('{withheld} tevkifat kodu tanımlı değil; faturada elle seçin.', { withheld }))
    const uomCode = unitOf(l.uomCode, units)
    if (!uomCode && l.uomCode) warnings.add(__('{uomCode} birimi tanımlı değil; satırın birimini denetleyin.', { uomCode: l.uomCode }))
    const { discount, ...price } = priceLine(l)
    return {
      ...(variantId ? { variantId } : {}),
      description: (l.name || l.description || sourceText('Satır {no}', { no: l.no })).slice(0, 500),
      ...price,
      ...(uomCode ? { uomCode } : {}),
      ...(discount ? { discount } : {}),
      taxIds: [...new Set(taxIds)],
      ...(withheld && withholdings.has(withheld) ? { withholdingCode: withheld } : {}),
      ...(exemptionCode ? { exemptionCode } : {}),
    }
  })
  return { lines, warnings: [...warnings] }
}

export function inboxConvertHandlers(deps: EDocumentDeps) {
  const candidates = async (r: InboxRow, partnerId: string | undefined) => {
    if (!partnerId) return []
    if (r.kind === 'eirsaliye') return (await deps.stock.openReceipts(partnerId)).map((t) => ({ ...t, sameNumber: false }))
    // Numarası bu belgeyle aynı olan, elle girilmiş fatura önde gelir; ikinci kez açılırsa borç iki kat görünür.
    const bills = (await deps.bills.linkable(partnerId, r.document_no)).map((b) => ({ id: b.id, label: b.label, sameNumber: b.supplierNo === r.document_no }))
    return [...bills.filter((b) => b.sameNumber), ...bills.filter((b) => !b.sameNumber)]
  }

  const conversion: QueryHandlerRegistration<{ id: string }, InboxConversionDto> = {
    query: GetInboxConversion,
    access: INBOX_CONVERT,
    validate: validator(readId),
    async handle({ id }) {
      const r = await loadInbox(deps, id)
      const blocker = blockerOf(deps, r, !!(await liveTarget(deps, r)))
      const target = r.kind === 'efatura' ? 'bill' : 'receipt'
      if (blocker) return { target, blocker, partner: null, lines: [], products: [], candidates: [] }
      const d = readUbl(await inboxContent(deps, id))
      const [partner, products] = await Promise.all([deps.inboxPartners.find(r.sender_vkn), deps.catalog.products()])
      const matched = await matchLines(deps, partner?.id, d.lines, products)
      return {
        target,
        blocker,
        partner: partner ?? null,
        lines: d.lines.map((l) => ({ lineNo: l.no, variantId: matched.get(l.no) ?? '' })),
        products,
        candidates: await candidates(r, partner?.id),
      }
    },
  }

  /** Seçilen eşleşme sonraki belgede hazır gelir. */
  async function remember(ctx: HandlerContext, partnerId: string, lines: readonly DocumentLineDto[], variants: ReadonlyMap<string, string>) {
    const updated_at = ctx.now().toISOString()
    for (const [item_key, variant_id] of new Map(lines.flatMap((l) => (variants.has(l.no) ? [[itemKey(l), variants.get(l.no)!] as const] : [])))) {
      if (!(await deps.t.itemMatches.update({ partner_id: partnerId, item_key }, { variant_id, updated_at })))
        await deps.t.itemMatches.insert({ id: ctx.newId(), company_id: ctx.companyId!, partner_id: partnerId, item_key, variant_id, updated_at })
    }
  }

  async function toBill(r: InboxRow, d: DocumentContentDto, partnerId: string, variants: ReadonlyMap<string, string>) {
    const { lines, warnings } = await billLines(deps, d, variants)
    const refs = (label: string, list: DocumentContentDto['orders']) => (list.length ? [`${label}: ${list.map((x) => x.no).join(', ')}`] : [])
    const bill = await deps.bills.create({
      inboxId: r.id,
      partnerId,
      supplierInvoiceNo: r.document_no,
      invoiceDate: d.issueDate,
      currencyCode: d.currency,
      // Sipariş ve irsaliye referansı taslağa taşınır (kabul 6).
      notes: [...refs(__('Sipariş no'), d.orders), ...refs(__('İrsaliye no'), d.dispatches), ...d.notes].join('\n').slice(0, 2000),
      lines,
      // Silinen taslağın yerine yenisi açılabilsin diye belge sürümü de anahtardadır.
      idempotencyKey: `edocument.inbox:${r.id}:${r.version}`,
    })
    if (scaled(bill.payable) !== scaled(rounded(scaled(d.totals.payable), 2)))
      warnings.push(__('Taslağın ödenecek tutarı {payable}, belgede {payable2} {currency}; satır ve vergileri karşılaştırın.', { payable: bill.payable, payable2: rounded(scaled(d.totals.payable), 2), currency: d.currency }))
    return { type: 'bill' as const, record: bill, warnings }
  }

  async function toReceipt(ctx: HandlerContext, r: InboxRow, d: DocumentContentDto, partnerId: string, variants: ReadonlyMap<string, string>) {
    const units = await deps.inboxRefs.units()
    const answered = new Map((JSON.parse(r.response_lines) as InboxResponseLineDto[]).map((l) => [l.lineNo, l.received]))
    const accepted = d.lines
      .map((l, i) => ({ l, i, qty: rounded(scaled(answered.get(l.no) ?? l.qty), 3) }))
      .filter((x) => /[1-9]/.test(x.qty))
    failOn(accepted.flatMap(({ l, i }) => (variants.has(l.no) ? [] : [{ path: `lines.${i}.variantId`, message: __('mal kabulde her satır ürün ister') }])))
    const receipt = await deps.stock.createReceipt({
      inboxId: r.id,
      documentNo: r.document_no,
      partnerId,
      date: today(ctx),
      lines: accepted.map(({ l, qty }) => {
        const uomCode = unitOf(l.uomCode, units)
        return { lineNo: l.no, variantId: variants.get(l.no)!, qty, ...(uomCode ? { uomCode } : {}) }
      }),
    })
    if (!receipt) throw new DomainError(__('Seçilen ürünlerin hiçbiri stokta izlenmiyor; mal kabul açılmadı.'))
    return { type: 'receipt' as const, record: receipt, warnings: [] as string[] }
  }

  type Input = Ref & { targetId?: string; accept?: boolean; lines?: ReadonlyArray<{ lineNo: string; variantId?: string }> }
  const convert: CommandHandlerRegistration<Input, { document: InboxDetailDto; warnings: readonly string[] }> = {
    command: ConvertInbox,
    access: INBOX_CONVERT,
    validate: validator((r, input) => {
      const targetId = r.text('targetId', { pattern: ID })
      const raw = (input as { lines?: unknown } | null)?.lines
      if (raw !== undefined && !Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('liste olmalı') })
      const lines = Array.isArray(raw)
        ? raw.slice(0, 1000).map((item, i) => {
            const l = new InputReader(item)
            const lineNo = l.text('lineNo', { required: true, max: 20 }) ?? ''
            const variantId = l.text('variantId', { pattern: ID })
            r.absorb(`lines.${i}`, l)
            return { lineNo, ...(variantId ? { variantId } : {}) }
          })
        : undefined
      const accept = r.bool('accept') === true
      return { ...readRef(r), ...(accept ? { accept } : {}), ...(targetId ? { targetId } : {}), ...(lines ? { lines } : {}) }
    }),
    async handle(input, ctx) {
      const r = await loadInbox(deps, input.id)
      if (r.version !== input.version) throw new ConflictError(__('Belge siz bakarken değişti; sayfayı yenileyin.'))
      const blocker = blockerOf(deps, r, !!(await liveTarget(deps, r)))
      if (blocker) throw new DomainError(blocker)
      const d = readUbl(await inboxContent(deps, r.id))
      const known = await deps.inboxPartners.find(r.sender_vkn)
      if (input.accept && !(await ctx.can('edocument.inbox.respond')))
        throw new AuthorizationError(__('Gelen belgeyi kabul etme yetkiniz yok.'))
      const answer = input.accept ? acceptance(ctx, r, d.lines) : {}

      let made
      if (input.targetId) {
        const link = (await candidates(r, known?.id)).find((c) => c.id === input.targetId)
        if (!link) failOn([{ path: 'targetId', message: __('kayıt artık bağlanamıyor; listeden yeniden seçin') }])
        const record = r.kind === 'efatura' ? await deps.bills.find(input.targetId) : await deps.stock.receipt(input.targetId)
        if (!record) throw new DomainError(__('Seçilen kayıt bulunamadı.'))
        made = { type: r.kind === 'efatura' ? ('bill' as const) : ('receipt' as const), record, warnings: [] as string[] }
      } else {
        const partner = known ?? (await deps.inboxPartners.create(d.supplier))
        const variants = input.lines
          ? new Map(input.lines.flatMap((l) => (l.variantId ? [[l.lineNo, l.variantId] as const] : [])))
          : await matchLines(deps, partner.id, d.lines, await deps.catalog.products())
        made = r.kind === 'efatura' ? await toBill(r, d, partner.id, variants) : await toReceipt(ctx, r, d, partner.id, variants)
        await remember(ctx, partner.id, d.lines, variants)
      }
      await deps.t.inbox.updateVersioned({ id: r.id }, r.version, {
        status: 'converted',
        target_type: made.type,
        target_id: made.record.id,
        target_no: made.record.number,
        ...answer,
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(INBOX_RESOURCE, r.id, { status: { before: r.status, after: 'converted' }, target: { after: `${made.type}:${made.record.id}` } })
      if (input.accept) {
        ctx.audit.resource(INBOX_RESOURCE, r.id, { response: { before: r.response, after: 'accepted' } })
        await ctx.jobs.enqueue(RespondInboxJob, { inboxId: r.id })
      }
      const what = made.type === 'bill' ? __('alış faturasına') : __('mal kabule')
      await ctx.activity.note(INBOX_RESOURCE, r.id, `${input.targetId ? sourceText('Var olan') : sourceText('Yeni')} ${what} ${input.targetId ? sourceText('bağlandı') : sourceText('dönüştürüldü')} (${dmy(today(ctx))}).`)
      return { document: await inboxDetail(deps, ctx, r.id), warnings: made.warnings }
    },
  }
  return { queries: [conversion] as unknown[], commands: [convert] as unknown[] }
}
