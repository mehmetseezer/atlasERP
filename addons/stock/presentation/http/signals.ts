/** Emrin "sırada ne var" listesi; kayıt sayfası ile çalışma alanı aynı biçimi kullanır (ADR-0077). */
import { __, amountText } from '@atlas/kernel'
import type { TransferDto, TransferLineInsightDto, TransferSummaryDto } from '../../contracts/index.ts'

export interface Todo {
  readonly tone: 'danger' | 'warning' | 'info'
  readonly title: string
  readonly detail: string
  /** `form`: sayfadaki süreç formunun kimliği. Yapılacak bir şey ya da izin yoksa null: konu yine görünür. */
  readonly action: { readonly text: string; readonly href?: string; readonly form?: string; readonly primary?: boolean } | null
}

export const dmy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '')
export const daysLate = (date: string, today: string) => Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000)
export const isOpen = (status: string) => status === 'draft' || status === 'waiting' || status === 'ready'
const qty = (v: string) => amountText(v, { min: 0, max: 3 })

export interface TransferContext {
  readonly doc: TransferDto
  readonly today: string
  readonly insights: readonly TransferLineInsightDto[]
  /** Eksik mal için başka depodan açılmış emirler */
  readonly requests: readonly TransferDto[]
  /** Aynı tedarikçinin aynı irsaliye numarasıyla girilmiş başka kabulü */
  readonly duplicate: TransferSummaryDto | null
  readonly can: { readonly confirm: boolean; readonly create: boolean; readonly update: boolean }
  readonly show: (id: string) => string
}

export function transferTodos(c: TransferContext): Todo[] {
  const { doc: d, can } = c
  const todos: Todo[] = []
  const late = isOpen(d.status) ? daysLate(d.scheduledDate, c.today) : 0
  if (late > 0) todos.push({ tone: 'danger', title: __('Planlanan gün {days} gün geçti', { days: late }), detail: __('Planlanan tarih {date}', { date: dmy(d.scheduledDate) }), action: null })
  if (d.status === 'draft') todos.push({ tone: 'info', title: __('Emir taslak'), detail: __('Satırları kontrol edip onaylayın; mal onayda ayrılır.'), action: can.confirm ? { text: __('Onayla'), form: 'act-confirm', primary: true } : null })
  if (d.stage === 'transit' && d.status === 'ready')
    todos.push({ tone: 'info', title: __('Mal yolda'), detail: __('Gelen miktarı yazıp teslim alın. Eksik gelirse kalan yolda görünmeye devam eder; gelmeyecekse gönderen depoya geri yazın ya da kayıp olarak kapatın.'), action: null })
  const shared = new Map<string, { name: string; items: string[] }>()
  const code = new Map(d.lines.map((l) => [l.id, l.variantCode]))
  for (const i of c.insights.filter((x) => Number(x.missing) > 0)) {
    const next = i.incoming[0]
    todos.push({
      tone: 'warning',
      title: __('{code}: {qty} eksik', { code: code.get(i.lineId) ?? '', qty: qty(i.missing) }),
      detail: next ? __('{date} günü {qty} gelecek ({no}).', { date: next.date ? dmy(next.date) : __('belirsiz'), qty: qty(next.qty), no: next.no }) : __('Bu depoya gelecek mal görünmüyor.'),
      action: null,
    })
    for (const e of i.elsewhere) {
      const at = shared.get(e.warehouseId) ?? { name: e.warehouseName, items: [] }
      at.items.push(`${code.get(i.lineId)}: ${qty(e.qty)}`)
      shared.set(e.warehouseId, at)
    }
  }
  const asked = c.requests.filter((r) => isOpen(r.status) || r.followUps.some((f) => isOpen(f.status)))
  for (const r of asked) {
    const coming = r.followUps.find((f) => isOpen(f.status))
    todos.push({ tone: 'info', title: coming ? __('Başka depodan istenen mal yolda') : __('Başka depodan mal istendi'), detail: `${r.number} · ${r.fromLocationPath} → ${r.toLocationPath}`, action: { text: __('Transferi aç'), href: c.show(coming?.id ?? r.id) } })
  }
  if (!asked.length && can.create)
    for (const [id, w] of shared) todos.push({ tone: 'info', title: __('{warehouse} deposunda var', { warehouse: w.name }), detail: w.items.join(', '), action: { text: __('Buradan iste'), form: `request-${id}` } })
  for (const f of d.followUps.filter((x) => isOpen(x.status)))
    todos.push(
      f.stage === 'transit'
        ? { tone: 'info', title: __('Mal yolda, karşı depo teslim almadı'), detail: f.number, action: { text: __('Teslim alma emrini aç'), href: c.show(f.id) } }
        : { tone: 'info', title: f.stage === 'inspect' ? __('Mal kontrol bekliyor') : __('Mal rafa konmayı bekliyor'), detail: __('{number}: bitene kadar satılamaz.', { number: f.number }), action: { text: __('Emri aç'), href: c.show(f.id) } }
    )
  if (c.duplicate) todos.push({ tone: 'warning', title: __('Bu irsaliye numarası daha önce girilmiş'), detail: `${d.documentNo} · ${c.duplicate.number}`, action: { text: __('Öteki kabulü aç'), href: c.show(c.duplicate.id) } })
  else if (d.type === 'receipt' && d.status === 'done' && d.partnerId && !d.documentNo) todos.push({ tone: 'info', title: __('Tedarikçinin irsaliye numarası yazılmadı'), detail: __('Alış faturası geldiğinde karşılaştırmak için gerekir.'), action: can.update ? { text: __('Yaz'), href: '#documentNo' } : null })
  return todos
}
