/** Okutulan kodun karşılığı ve okutma zorunluluğu (Modül Kitapçığı stock, "Ayarlar" > barkod okutma zorunluluğu). */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ResolveScan, type ScanResultDto, type ValidateLineInput } from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import { gtinForms, parseGs1 } from '../domain/gs1.ts'
import { READ, type StockDeps } from './deps.ts'
import type { StockProduct } from './ports/catalog.ts'
import type { TransferLineRow } from './rows.ts'

const productScan = (p: StockProduct, qty: string, lotCode: string | null = null, expiryDate: string | null = null): ScanResultDto => ({
  kind: 'product',
  variantId: p.variantId,
  variantCode: p.code,
  variantName: p.name,
  tracking: p.tracking,
  uomCode: p.uomCode,
  qty,
  lotCode,
  expiryDate,
  transferLines: [],
})

/** Sıra: lokasyon, ürün barkodu, GS1 etiketi, lot/seri numarası, ürün kodu. */
export async function resolveScan(deps: StockDeps, code: string): Promise<ScanResultDto | undefined> {
  const location = await deps.t.locations.findOne({ barcode: code })
  if (location?.warehouse_id) return { kind: 'location', locationId: location.id, path: location.path, name: location.name, warehouseId: location.warehouse_id }
  const gs1 = parseGs1(code)
  for (const barcode of gs1 ? gtinForms(gs1.gtin) : [code]) {
    const hit = await deps.catalog.byBarcode(barcode)
    if (!hit || hit.product.type !== 'stockable') continue
    const each = parse(await deps.catalog.convert(hit.product.variantId, hit.qty, hit.uomCode, hit.product.uomCode), QTY)
    return productScan(hit.product, format(each * BigInt(gs1?.count ?? '1'), QTY), gs1?.serial ?? gs1?.lot ?? null, gs1?.expiry ?? null)
  }
  if (gs1) return undefined
  const lot = (await deps.t.lots.find({ code }))[0]
  const tracked = lot && (await deps.catalog.product(lot.variant_id))
  if (tracked) return productScan(tracked, format(1000n, QTY), lot.code, lot.expiry_date)
  const byCode = (await deps.catalog.find(code)).find((p) => p.code === code)
  return byCode ? productScan(byCode, format(1000n, QTY)) : undefined
}

/** Okutma zorunluysa yapılan her satırda satırın ürününe ait bir kod okutulmuş olmalı. */
export async function requireScans(deps: StockDeps, lines: readonly TransferLineRow[], given: readonly ValidateLineInput[] | undefined): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  for (const line of lines) {
    const v = given?.find((g) => g.lineId === line.id)
    if (given && (!v || parse(v.qtyDone, QTY) === 0n)) continue
    const path = `lines.${line.sequence - 1}.barcode`
    const product = await deps.catalog.product(line.variant_id)
    if (!v?.barcode) {
      issues.push({ path, message: __('{code}: barkod okutulmadı', { code: product?.code ?? '' }) })
      continue
    }
    const found = await resolveScan(deps, v.barcode)
    // Aynı lot numarası başka üründe de bulunabilir.
    const own = (found?.kind === 'product' && found.variantId === line.variant_id) || !!(await deps.t.lots.findOne({ variant_id: line.variant_id, code: v.barcode }))
    if (!own) issues.push({ path, message: __('{barcode} barkodu {code} için tanımlı değil', { barcode: v.barcode, code: product?.code ?? __('bu ürün') }) })
  }
  if (issues.length) throw new ValidationError(__('Barkod okutma zorunlu: {message}', { message: issues.map((i) => i.message).join('; ') }), issues)
}

export function scanQueryHandlers(deps: StockDeps) {
  const resolve: QueryHandlerRegistration<{ code: string; transferId?: string }, ScanResultDto> = {
    query: ResolveScan,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const code = r.text('code', { required: true, max: 120 }) ?? ''
      const transferId = r.text('transferId', { pattern: ID })
      r.done()
      return { code, ...(transferId ? { transferId } : {}) }
    },
    async handle(input) {
      const found = await resolveScan(deps, input.code)
      if (!found) throw new NotFoundError(__('{code} tanınmadı: bu barkodla ürün, lokasyon ya da lot yok.', { code: input.code }))
      if (found.kind !== 'product' || !input.transferId) return found
      const lines = await deps.t.transferLines.find({ transfer_id: input.transferId, variant_id: found.variantId }, { orderBy: [['sequence', 'asc']] })
      const transferLines = await Promise.all(
        lines.map(async (l) => ({ lineId: l.id, qty: format(parse(await deps.catalog.convert(l.variant_id, found.qty, found.uomCode, l.uom_code), QTY), QTY) }))
      )
      return { ...found, transferLines }
    },
  }
  return [resolve]
}
