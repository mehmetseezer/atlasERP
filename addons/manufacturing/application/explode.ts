/** Reçete: geçerli reçetenin bulunması ve malzeme ihtiyacı (iş kuralı 2). */
import { ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ExplodeBom, FindBom, type BomDetailDto, type MaterialNeedDto } from '../contracts/index.ts'
import { QTY, format, isDecimal, parse } from '../domain/decimal.ts'
import { materialNeed } from '../domain/planning.ts'
import { findBomLines } from './bom-line.ts'
import { toBom, type BomRow } from './bom.ts'
import type { ProductInfo, ProductionDeps, Products } from './ports.ts'
import type { BomLineRow } from './rows.ts'

const READ = { permission: 'manufacturing.bom.read' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DEPTH = 20

export interface MaterialNeed {
  readonly product: ProductInfo
  readonly operationNo: number | null
  qty: bigint
}

/** Patlatmanın okudukları; planlama çalıştırması bunları bellekten verir (application/mrp-data.ts). */
export interface ExplodeDeps {
  readonly t: { readonly boms: Pick<ScopedTable<BomRow>, 'find'>; readonly bomLines: Pick<ScopedTable<BomLineRow>, 'find'> }
  readonly products: Products
}

const isValid = (b: BomRow, date: string) => (!b.valid_from || b.valid_from <= date) && (!b.valid_to || b.valid_to >= date)

/** O tarihte geçerli reçete: önce varsayılan, sonra en son değişen */
export async function findBom(deps: ExplodeDeps, variantId: string, date: string, kind?: 'normal' | 'phantom'): Promise<BomRow | undefined> {
  const rows = await deps.t.boms.find({ variant_id: variantId, status: 'active', ...(kind ? { kind } : {}) }, { orderBy: [['is_default', 'desc'], ['updated_at', 'desc']] })
  return rows.find((b) => isValid(b, date))
}

/** Reçetenin malzemeleri stok biriminde; fantom reçete yerine kendi malzemeleri gelir, aynı malzeme operasyon bazında toplanır. */
export async function explode(deps: ExplodeDeps, bom: BomRow, orderQty: bigint, date: string): Promise<MaterialNeed[]> {
  const needs = new Map<string, MaterialNeed>()
  const walk = async (b: BomRow, qty: bigint, operationNo: number | null | undefined, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH) throw new ValidationError(__('Reçete çok derin; fantom reçeteler birbirini içeriyor olabilir.'), [])
    for (const line of await deps.t.bomLines.find({ bom_id: b.id }, { orderBy: [['sequence', 'asc']] })) {
      const product = await deps.products.find(line.variant_id)
      if (!product) throw new ValidationError(__('{code} reçetesindeki malzemelerden biri artık yok.', { code: b.code }), [])
      const from = line.uom_code || product.uomCode
      const [fromDecimals, toDecimals] = await Promise.all([deps.products.decimals(from), deps.products.decimals(product.uomCode)])
      let need = materialNeed({ qty: line.qty, scrapPercent: line.scrap_percent }, qty, b.qty, from === product.uomCode ? toDecimals : Math.max(fromDecimals, QTY))
      if (from !== product.uomCode) {
        // Çevrim yakına yuvarlar; küçük miktar sıfıra düşerse birimin en küçük adımı alınır.
        const converted = parse(await deps.products.convert(line.variant_id, format(need, QTY), from, product.uomCode), QTY)
        need = converted > 0n ? converted : 10n ** BigInt(QTY - Math.min(QTY, toDecimals))
      }
      // Fantomun operasyon sırası üst rotada anlam taşımaz: üst satırınki geçerlidir.
      const step = operationNo === undefined ? line.operation_no || null : operationNo
      const phantom = await findBom(deps, line.variant_id, date, 'phantom')
      if (phantom) {
        await walk(phantom, need, step, depth + 1)
        continue
      }
      const key = `${line.variant_id}:${step ?? ''}`
      const known = needs.get(key)
      if (known) known.qty += need
      else needs.set(key, { product, operationNo: step, qty: need })
    }
  }
  await walk(bom, orderQty, undefined, 0)
  return [...needs.values()]
}

export function explodeQueryHandlers(deps: ProductionDeps) {
  const day = (input: { date?: string }, ctx: Pick<HandlerContext, 'now'>) => input.date ?? localDate(ctx.now())
  const find: QueryHandlerRegistration<{ variantId: string; date?: string }, BomDetailDto | null> = {
    query: FindBom,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const date = r.text('date', { pattern: DATE })
      r.done()
      return { variantId, ...(date ? { date } : {}) }
    },
    async handle(input, ctx) {
      const row = await findBom(deps, input.variantId, day(input, ctx))
      return row ? { ...toBom(row), lines: await findBomLines(deps.t.bomLines, row.id) } : null
    },
  }
  const needs: QueryHandlerRegistration<
    { variantId: string; qty: string; date?: string },
    { readonly bomId: string; readonly materials: readonly MaterialNeedDto[] } | null
  > = {
    query: ExplodeBom,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const qty = r.text('qty', { required: true }) ?? ''
      if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) r.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalık') })
      const date = r.text('date', { pattern: DATE })
      r.done()
      return { variantId, qty, ...(date ? { date } : {}) }
    },
    async handle(input, ctx) {
      const date = day(input, ctx)
      const row = await findBom(deps, input.variantId, date)
      if (!row) return null
      const materials = await explode(deps, row, parse(input.qty, QTY), date)
      return { bomId: row.id, materials: materials.map((m) => ({ variantId: m.product.variantId, uomCode: m.product.uomCode, operationNo: m.operationNo, qty: format(m.qty, QTY) })) }
    },
  }
  return [find, needs]
}
