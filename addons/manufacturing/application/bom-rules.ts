/** Reçetenin kayıt kuralları (iş kuralı 1): ürün, birim, operasyon ve döngü denetimi. */
import { ValidationError, __ } from '@atlas/kernel'
import type { BomDocumentInput } from '../contracts/index.ts'
import { findCycle } from '../domain/planning.ts'
import type { ProductInfo, ProductionDeps } from './ports.ts'

/** Kaydedilen ve kullanıma alınan reçetenin ürün, birim, operasyon ve döngü denetimi */
export async function assertBomRules(deps: ProductionDeps, input: Omit<BomDocumentInput, 'code' | 'revision'>, selfId?: string): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const info = new Map<string, ProductInfo | undefined>()
  const product = async (id: string) => {
    if (!info.has(id)) info.set(id, await deps.products.find(id))
    return info.get(id)
  }
  const made = await product(input.variantId)
  if (made && made.type !== 'stockable') issues.push({ path: 'variantId', message: __('mamul stok takipli bir ürün olmalı') })
  else if (made && !made.canBeManufactured) issues.push({ path: 'variantId', message: __('ürün kartında "Üretilebilir" işaretli değil') })

  const operations = input.routingId ? await deps.t.routingLines.count({ routing_id: input.routingId }) : 0
  for (const [i, line] of input.lines.entries()) {
    if (line.operationNo && line.operationNo > operations)
      issues.push({ path: `lines.${i}.operationNo`, message: operations ? __('rotada {operations} operasyon var', { operations }) : __('önce reçeteye rota seçin') })
    const p = await product(line.variantId)
    if (!p || !line.uomCode || line.uomCode === p.uomCode) continue
    try {
      await deps.products.convert(line.variantId, '1', line.uomCode, p.uomCode)
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error
      issues.push({ path: `lines.${i}.uomCode`, message: __('stok birimine ({uomCode}) çevrimi yok', { uomCode: p.uomCode }) })
    }
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)

  const boms = (await deps.t.boms.select({ where: { status: { in: ['draft', 'active'] } } })).filter((b) => b.id !== selfId)
  const lines = boms.length ? await deps.t.bomLines.select({ where: { bom_id: { in: boms.map((b) => b.id) } } }) : []
  const cycle = findCycle(
    input.variantId,
    input.lines.map((l) => l.variantId),
    (id) => {
      const own = new Set(boms.filter((b) => b.variant_id === id).map((b) => b.id))
      return lines.filter((l) => own.has(l.bom_id)).map((l) => l.variant_id)
    }
  )
  if (cycle) {
    const names = await Promise.all([input.variantId, ...cycle].map(async (id) => (await product(id))?.code ?? id))
    throw new ValidationError(__('Reçete döngüsü: ürün kendi malzemesi olamaz ({names}).', { names: names.join(' > ') }), [])
  }
}
