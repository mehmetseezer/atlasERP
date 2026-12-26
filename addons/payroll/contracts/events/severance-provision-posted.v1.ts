/**
 * Integration event sözleşmesi: payroll.severance-provision-posted.v1 (Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface SeveranceProvisionPostedV1Payload {
  readonly provisionId: string
  readonly number: string
  readonly month: string
  /** Muhasebe tarihi: ayın son günü */
  readonly date: string
  /** Masraf merkezlerinin önceki karşılığa göre farkı (TL); azalışta eksi. Kişi bilgisi taşımaz. */
  readonly costCenters: ReadonlyArray<{ readonly costCenter: string; readonly change: string }>
}

export const SeveranceProvisionPostedV1 = defineEvent<SeveranceProvisionPostedV1Payload>('payroll.severance-provision-posted.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseSeveranceProvisionPostedV1(payload: unknown): SeveranceProvisionPostedV1Payload {
  const v = (payload ?? {}) as Partial<SeveranceProvisionPostedV1Payload>
  for (const key of ['provisionId', 'number', 'month', 'date'] as const)
    if (typeof v[key] !== 'string' || v[key].length === 0) throw new Error(`${key} boş olmayan metin olmalı`)
  if (!Array.isArray(v.costCenters)) throw new Error('costCenters liste olmalı')
  const costCenters = (v.costCenters as Array<Partial<SeveranceProvisionPostedV1Payload['costCenters'][number]>>).map((c) => {
    if (typeof c?.costCenter !== 'string' || typeof c.change !== 'string') throw new Error('costCenters merkez ve fark taşımalı')
    return { costCenter: c.costCenter, change: c.change }
  })
  return { provisionId: v.provisionId!, number: v.number!, month: v.month!, date: v.date!, costCenters }
}
