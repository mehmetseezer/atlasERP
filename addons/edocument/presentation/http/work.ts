/** Yapılacak işlerin ekranda gösterimi: çalışma alanı, dönem kontrolü ve kayıttaki "Sıradaki iş". */
import { __, translateStored, translated } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { GetWorklist, type WorkItemDto, type WorkKindDto } from '../../contracts/index.ts'
import { dmy, trMoney } from './form-errors.ts'
import { KIND } from './labels.ts'

export const WORK: Readonly<Record<WorkKindDto, { text: string; variant: string; action: string }>> = translated({
  answer: { text: 'Yanıt bekliyor', variant: 'warning', action: 'İncele ve yanıtla' },
  fix: { text: 'Gönderilemedi', variant: 'danger', action: 'Düzelt' },
  cancel: { text: 'İptal iletilemedi', variant: 'danger', action: 'Yeniden ilet' },
  decide: { text: 'Alıcı reddetti', variant: 'danger', action: 'Karar ver' },
  send: { text: 'Gönderilmedi', variant: 'info', action: 'Gönder' },
  convert: { text: 'Kayda alınmadı', variant: 'info', action: 'Kayda al' },
})
export const left = (days: number) => (days <= 0 ? __('bugün son gün') : __('{days} gün kaldı', { days }))

export function workRow(ctx: HttpRequestContext, i: WorkItemDto) {
  const label = WORK[i.work]
  return {
    badge: { text: label.text, variant: i.daysLeft !== null && i.daysLeft <= 2 ? 'danger' : label.variant },
    kind: i.direction === 'in' ? __('Gelen {kind}', { kind: KIND[i.documentKind] }) : KIND[i.documentKind],
    no: i.documentNo,
    partner: i.partnerName,
    date: dmy(i.issueDate),
    total: i.documentKind === 'eirsaliye' ? '' : `${trMoney(i.total)} ${i.currencyCode}`,
    detail: [i.daysLeft !== null ? left(i.daysLeft) : '', translateStored(i.reason)].filter(Boolean).join(' · '),
    action: label.action,
    href: ctx.url(`${i.direction === 'in' ? 'inbox-' : ''}${i.documentKind}.show`, { id: i.id }),
  }
}

/** Bu belgede iş kalmadığında açılacak sıradaki belge */
export async function nextWork(ctx: HttpRequestContext, currentId: string) {
  if (!(await ctx.can('edocument.workspace.read'))) return null
  const { items, counts } = await ctx.queries.ask(GetWorklist, {})
  const next = items.find((i) => i.id !== currentId)
  const total = Object.values(counts).reduce((a, b) => a + b, 0) - (items.some((i) => i.id === currentId) ? 1 : 0)
  return next ? { ...workRow(ctx, next), total, all: ctx.url('workspace.index') } : null
}
