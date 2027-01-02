/**
 * Adımlı akışın ara lokasyonları ve maldan seçim (ADR-0043). Sevk alanı, kabul alanı ve kontrol alanı deponun iç
 * lokasyonlarıdır: mal şirketin stokundadır, hareketi değerleme üretmez.
 */
import { ConflictError, __, translated } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { QTY, format, min, parse } from '../domain/decimal.ts'
import { LOCATION_RESOURCE, type StockDeps } from './deps.ts'
import { postMove } from './moves.ts'
import type { StockProduct } from './ports/catalog.ts'
import { expired, release, reserveQuant, sortForPicking } from './reservations.ts'
import type { LocationRow, LotRow, QuantRow, TransferLineRow, TransferRow, WarehouseRow } from './rows.ts'
import type { StockSettings } from './settings.ts'
import { locationMap, pickable } from './stock-queries.ts'

const STAGING = translated({
  output: { code: 'SEVK', name: 'Sevk alanı' },
  input: { code: 'KABUL', name: 'Mal kabul alanı' },
  inspection: { code: 'KONTROL', name: 'Kontrol alanı' },
  /** Başka depodan yola çıkmış, bu depo teslim alana kadar satılamayan mal (ADR-0077) */
  in_transit: { code: 'YOLDA', name: 'Yoldaki mal' },
} as const)
export type StagingKey = keyof typeof STAGING

/** Deponun ara lokasyonu; ilk kullanımda açılır. */
export async function stagingOf(deps: StockDeps, ctx: HandlerContext, w: WarehouseRow, key: StagingKey): Promise<LocationRow> {
  const found = await deps.t.locations.findOne({ warehouse_id: w.id, system_key: key })
  if (found) return found
  const now = ctx.now().toISOString()
  // Kullanıcının aynı kodlu rafı ara lokasyon yapılmaz.
  const code = (await deps.t.locations.findOne({ path: `${w.code}/${STAGING[key].code}` })) ? `${STAGING[key].code}-ALANI` : STAGING[key].code
  const row: LocationRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    warehouse_id: w.id,
    parent_id: w.stock_location_id,
    code,
    path: `${w.code}/${code}`,
    name: STAGING[key].name,
    usage: key === 'in_transit' ? 'transit' : 'internal',
    system_key: key,
    partner_id: null,
    is_blocked: 0,
    barcode: '',
    is_active: 1,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.locations.insert(row)
  ctx.audit.resource(LOCATION_RESOURCE, row.id)
  return row
}

export const quantKey = (q: Pick<QuantRow, 'location_id' | 'lot_id'>) => `${q.location_id}|${q.lot_id ?? ''}`

export interface ChooseRequest {
  readonly product: StockProduct
  readonly from: LocationRow
  readonly ownerId: string | null
  /** Stok biriminde */
  readonly qty: bigint
  /** Elle girilen lot/seri kırılımı; boşsa otomatik seçilir */
  readonly plan: ReadonlyArray<{ readonly code: string; readonly qty: string }>
  /** Satırın kendi rezervasyonu: önce buradan alınır */
  readonly preferred: ReadonlySet<string>
  /** Yalnızca kendi rezervasyonundan (sevk alanında başka emirlerin malı da durur) */
  readonly onlyPreferred?: boolean
}
export interface Choice {
  readonly from: LocationRow
  readonly lot: LotRow | null
  readonly qty: bigint
}

/** Çıkışta hangi lokasyon ve lottan alınacağını seçer; takipsiz üründe karşılanamayan miktar `left` ile döner. */
export async function chooseQuants(deps: StockDeps, ctx: Pick<HandlerContext, 'now'>, s: StockSettings, all: Map<string, LocationRow>, req: ChooseRequest): Promise<{ choices: Choice[]; left: bigint }> {
  const { product, from, plan, preferred } = req
  const today = localDate(ctx.now())
  const lots = new Map((await deps.t.lots.find({ variant_id: product.variantId })).map((l) => [l.id, l]))
  const candidates = sortForPicking(
    (await pickable(deps, all, product.variantId, from, req.ownerId)).filter((q) => (product.tracking === 'none' ? q.lot_id === null : q.lot_id !== null)),
    lots,
    all
  )
    .filter((q) => !req.onlyPreferred || preferred.has(quantKey(q)))
    // Otomatik seçimde SKT'si geçmiş lot alınmaz (FEFO açıksa); toplanmış mal zaten seçilmiştir. Rezerve edilenler öne.
    .filter((q) => plan.length || req.onlyPreferred || s.fefo !== 1 || !q.lot_id || !expired(lots.get(q.lot_id), today))
    .sort((a, b) => Number(preferred.has(quantKey(b))) - Number(preferred.has(quantKey(a))))
  // Başka emirlerin rezervasyonuna dokunulmaz.
  const free = new Map(candidates.map((q) => [q.id, parse(q.qty, QTY) - parse(q.reserved_qty, QTY)]))
  const wanted = plan.length
    ? plan.map((p) => ({ lot: [...lots.values()].find((l) => l.code === p.code), qty: parse(p.qty, QTY), code: p.code }))
    : [{ lot: undefined, qty: req.qty, code: '' }]
  const choices: Choice[] = []
  let short = 0n
  for (const w of wanted) {
    if (plan.length && !w.lot) throw new ConflictError(__('{code}: {code2} lotu/serisi stokta yok.', { code: product.code, code2: w.code }))
    let left = w.qty
    for (const q of candidates) {
      if (left === 0n) break
      if (w.lot && q.lot_id !== w.lot.id) continue
      const take = min(left, free.get(q.id)!)
      if (take <= 0n) continue
      choices.push({ from: all.get(q.location_id)!, lot: q.lot_id ? lots.get(q.lot_id)! : null, qty: take })
      free.set(q.id, free.get(q.id)! - take)
      left -= take
    }
    if (left > 0n && product.tracking !== 'none')
      throw new ConflictError(
        s.negative_stock === 1
          ? __('{code}: takipli üründe eksiye çıkış lot belirtilmeden yapılamaz.', { code: product.code })
          : __('{code}: {path} altında yeterli lot/seri yok.', { code: product.code, path: from.path })
      )
    short += left
  }
  return { choices, left: short }
}

export interface StagedPart {
  readonly locationId: string
  readonly lotId: string | null
  readonly qty: bigint
}

/**
 * Yerleştirme ve teslim alma emrinin satırına, ara lokasyondaki kendi malını ayırır. Aynı ürünün başka sevkten gelen lotu
 * da orada durabileceği için lot seçimi yapılmaz.
 */
export async function reserveParts(deps: StockDeps, ctx: HandlerContext, t: TransferRow, line: TransferLineRow, parts: readonly StagedPart[]): Promise<void> {
  for (const p of parts) {
    const q = await deps.t.quants.findOne({ variant_id: line.variant_id, location_id: p.locationId, lot_id: p.lotId, owner_id: t.owner_id })
    if (!q || p.qty <= 0n) continue
    const qty = min(p.qty, parse(q.qty, QTY) - parse(q.reserved_qty, QTY))
    if (qty > 0n)
      await reserveQuant(deps, ctx, q, qty, t.warehouse_id, {
        variantId: line.variant_id,
        sourceType: t.source_type || 'stock.transfer',
        sourceId: t.source_id || t.id,
        sourceLineId: line.source_line_id,
        transferLineId: line.id,
      })
  }
}

/** Ara lokasyondan (kabul, kontrol, yol) rafa giden emir */
export const isStaged = (t: Pick<TransferRow, 'stage'>) => t.stage === 'inspect' || t.stage === 'putaway' || t.stage === 'transit'

/** Sevk alanına toplanmış, henüz yola çıkmamış emir */
export const isPicked = (t: Pick<TransferRow, 'stage'>) => t.stage === 'picked' || t.stage === 'packed'

/**
 * Toplanan malı geldiği raflara koyar ve kolileri bozar. Toplama hareketleri satıra bağlı değildir (`transfer_line_id`
 * boş); ürün ve lot bazında net miktar, neyin nereden geldiğini verir. Emrin durumunu çağıran yazar.
 */
export async function putBackPicked(deps: StockDeps, ctx: HandlerContext, s: StockSettings, t: TransferRow): Promise<void> {
  const lines = await deps.t.transferLines.find({ transfer_id: t.id })
  for (const l of lines) {
    await release(deps, ctx, { transfer_line_id: l.id })
    await deps.t.transferLines.update({ id: l.id }, { qty_picked: format(0n, QTY) })
  }
  const all = await locationMap(deps)
  const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l]))
  const net = new Map<string, { variantId: string; lotId: string | null; locationId: string; qty: bigint }>()
  for (const m of (await deps.t.moves.find({ transfer_id: t.id })).filter((x) => !x.transfer_line_id))
    for (const [locationId, delta] of [[m.from_location_id, -parse(m.qty, QTY)], [m.to_location_id, parse(m.qty, QTY)]] as const) {
      const key = `${m.variant_id}|${m.lot_id ?? ''}|${locationId}`
      const row = net.get(key) ?? { variantId: m.variant_id, lotId: m.lot_id, locationId, qty: 0n }
      row.qty += delta
      net.set(key, row)
    }
  for (const stage of [...net.values()].filter((n) => n.qty > 0n))
    for (const origin of [...net.values()].filter((n) => n.qty < 0n && n.variantId === stage.variantId && n.lotId === stage.lotId)) {
      const qty = min(stage.qty, -origin.qty)
      if (qty <= 0n) continue
      const p = await deps.catalog.product(stage.variantId)
      await postMove(deps, ctx, s, {
        variantId: stage.variantId,
        productLabel: p ? `${p.code} ${p.name}` : stage.variantId,
        qty,
        from: all.get(stage.locationId)!,
        to: all.get(origin.locationId)!,
        lot: stage.lotId ? (lots.get(stage.lotId) ?? null) : null,
        ownerId: t.owner_id,
        date: localDate(ctx.now()),
        transferId: t.id,
        transferLineId: null,
        reason: `${t.number} toplama iptali`,
      })
      stage.qty -= qty
      origin.qty += qty
    }
  await deps.t.packageLines.delete({ transfer_id: t.id })
  await deps.t.packages.delete({ transfer_id: t.id })
}
