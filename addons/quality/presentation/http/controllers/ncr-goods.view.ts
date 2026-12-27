/** Uygunsuzluk ekranının karantina ve DÖF bölümü: malın yeri ve sıradaki adım. */
import { __ } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import type { NcrDto } from '../../../contracts/index.ts'
import type { Option } from '../outside.ts'

/** Kararın kullanıcıdan beklediği iş (iş kuralı 7) */
function nextStep(record: NcrDto): string {
  if (record.status !== 'dispositioned') return ''
  if (record.disposition === 'return') return __('Satın alma siparişinden ya da mal kabulden iade belgesi açın; mal karantinadan iade belgesiyle çıkar. İade tamamlanınca uygunsuzluğu kapatın.')
  if (record.disposition === 'rework') return record.held ? __('Üretimde yeniden işleme için iş emri açın. İş bitince uygunsuzluğu kapatın; mal karantinadan stoka bırakılır.') : __('Üretimde yeniden işleme için iş emri açın. İş bitince uygunsuzluğu kapatın.')
  return ''
}

export async function goodsView(ctx: HttpRequestContext, record: NcrDto, warehouses: Option[] | null) {
  const [canDispose, canQuarantine, canCapa, canUpdate, canReadInspection, canReadCapa] = await Promise.all(
    ['quality.ncr.disposition', 'stock.quarantine.post', 'quality.capa.create', 'quality.ncr.update', 'quality.inspection.read', 'quality.capa.read'].map((p) => ctx.can(p))
  )
  const url = (name: string) => ctx.url(`ncrs.${name}`, { id: record.id })
  const open = record.status === 'open' || record.status === 'under_review'
  return {
    place: record.held ? __('Mal karantinada.') : '',
    next: nextStep(record),
    canHold: warehouses !== null && open && !record.held && canDispose && canQuarantine && !!record.variantId && !!record.qty,
    warehouses: record.warehouseId ? null : warehouses,
    canOpenCapa: canCapa && canUpdate && !record.capaId,
    inspection: record.inspectionId && canReadInspection ? ctx.url('inspections.show', { id: record.inspectionId }) : '',
    capa: record.capaId && canReadCapa ? ctx.url('capas.show', { id: record.capaId }) : '',
    links: { hold: url('hold'), capa: url('capa') },
  }
}
