/**
 * Bekleyen edinimler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { AuthorizationError, Money, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CancelInvoiceAcquisitions,
  CreatePendingAcquisition,
  GetPendingAcquisition,
  GetPendingAcquisitionLimit,
  ListPendingAcquisitions,
  CardPendingAcquisition,
  IgnorePendingAcquisition,
  RestorePendingAcquisition,
  PendingAcquisitionMachine,
  PagePendingAcquisitions,
  type PendingAcquisitionStatus,
  type PendingAcquisitionDto,
  type CardPendingAcquisitionInput,
  type PendingAcquisitionInput,
} from '../contracts/index.ts'
import { CURRENCY } from '../domain/depreciation.ts'
import { loadSettings, type SettingsRow } from './settings.ts'

export type PendingAcquisitionRow = {
  id: string
  company_id: string
  invoice_no: string
  invoice_date: string
  vendor_bill_id: string
  invoice_line_id: string
  description: string
  qty: string
  amount: string
  asset_id: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'assets.pending-acquisition.read' } as const
const CREATE = { permission: 'assets.pending-acquisition.create' } as const
const RESOURCE = 'assets.pending-acquisition'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toPendingAcquisition(r: PendingAcquisitionRow): PendingAcquisitionDto {
  return {
    id: r.id,
    invoiceNo: r.invoice_no,
    invoiceDate: r.invoice_date,
    vendorBillId: r.vendor_bill_id,
    invoiceLineId: r.invoice_line_id,
    description: r.description,
    qty: r.qty,
    amount: r.amount,
    assetId: r.asset_id,
    status: r.status as PendingAcquisitionStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readPendingAcquisitionInput(r: InputReader): PendingAcquisitionInput {
  const invoiceNo = r.text('invoiceNo', { required: true, max: 200 }) ?? ''
  const invoiceDate = r.text('invoiceDate', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const vendorBillId = r.text('vendorBillId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const invoiceLineId = r.text('invoiceLineId', { required: true, max: 200 }) ?? ''
  const description = r.text('description', { required: true, max: 200 }) ?? ''
  const qty = r.text('qty', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  return {
    invoiceNo,
    invoiceDate: invoiceDate as string,
    vendorBillId: vendorBillId as string,
    invoiceLineId,
    description,
    qty: qty as string,
    amount: amount as string,
  }
}

const columnsOf = (input: PendingAcquisitionInput) => ({
    invoice_no: input.invoiceNo,
    invoice_date: input.invoiceDate,
    vendor_bill_id: input.vendorBillId,
    invoice_line_id: input.invoiceLineId,
    description: input.description,
    qty: input.qty,
    amount: input.amount,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/pending-acquisition-refs.ts). */
export interface PendingAcquisitionRefs {
  vendorBillId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli. */
async function assertRefs(refs: PendingAcquisitionRefs, input: PendingAcquisitionInput) {
  const links = [
    { path: 'vendorBillId', value: input.vendorBillId, find: refs.vendorBillId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, find } of links) {
    if (!value) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Geçmişte görünen alan farkı */
export const pendingAcquisitionChanges = (before: PendingAcquisitionRow, after: PendingAcquisitionRow) =>
  auditDiff({ ...toPendingAcquisition(before) }, { ...toPendingAcquisition(after) }, ['invoiceNo', 'invoiceDate', 'vendorBillId', 'invoiceLineId', 'description', 'qty', 'amount', 'assetId', 'status'])

const statusLabel = (id: string) => PendingAcquisitionMachine.states.find((st) => st.id === id)?.label ?? id

/** Kart işleri; komutlar çağıranın transaction'ına ve izinlerine tabidir (infrastructure/adapters/acquisition-cards.ts). */
export interface AcquisitionCards {
  /** Tutarı taslak karta ekler; kullanımdaki kart için değer artışı taslağı açar. */
  addTo(assetId: string, record: PendingAcquisitionDto): Promise<void>
  /** Yeni taslak kart açar; kimliğini döner. */
  open(card: { code: string; name: string; classId: string; cost: string }, record: PendingAcquisitionDto): Promise<string>
}

/** Karta dönüştür (iş kuralı 8): var olan taslak karta ekler, yeni kart açar ya da tutarı birden çok karta böler. */
function card(table: ScopedTable<PendingAcquisitionRow>, cards: AcquisitionCards): CommandHandlerRegistration<CardPendingAcquisitionInput, PendingAcquisitionDto> {
  return {
    command: CardPendingAcquisition,
    access: { permission: 'assets.pending-acquisition.card' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const assetId = r.text('assetId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
      if (assetId) {
        r.done()
        return { id, version, assetId }
      }
      const classId = r.text('classId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
      const code = r.text('code', { required: true, max: 26 }) ?? ''
      const name = r.text('name', { required: true, max: 200 }) ?? ''
      const count = r.int('count', { min: 1, max: 100 }) ?? 1
      r.done()
      return { id, version, classId, code, name, count }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Bekleyen edinim bulunamadı.'))
      if (before.status !== 'pending')
        throw new ValidationError(__('"Karta dönüştür" bu durumda yapılamaz (şu an: {status}).', { status: statusLabel(before.status) }), [])
      const record = toPendingAcquisition(before)
      let assetId = input.assetId
      if (assetId) await cards.addTo(assetId, record)
      else {
        const count = input.count ?? 1
        const parts = Money.parse(before.amount, CURRENCY).allocate(Array.from({ length: count }, () => 1))
        if (parts.some((p) => p.isZero())) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'count', message: __('tutar bu kadar karta bölünemez') }])
        for (const [i, cost] of parts.entries()) {
          const code = count > 1 ? `${input.code}-${i + 1}` : input.code!
          const opened = await cards.open({ code, name: input.name!, classId: input.classId!, cost: cost.toDecimalString() }, record)
          assetId ??= opened
        }
      }
      const patch = { status: 'carded', asset_id: assetId!, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: PendingAcquisitionRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, pendingAcquisitionChanges(before, after))
      return toPendingAcquisition(after)
    },
  }
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<PendingAcquisitionRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, PendingAcquisitionDto>['command'],
  id: (typeof PendingAcquisitionMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, PendingAcquisitionDto> {
  const step = PendingAcquisitionMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `assets.pending-acquisition.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Bekleyen edinim bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: PendingAcquisitionRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, pendingAcquisitionChanges(before, after))
      return toPendingAcquisition(after)
    },
  }
}

export function pendingAcquisitionQueryHandlers(table: ScopedTable<PendingAcquisitionRow>, settings: ScopedTable<SettingsRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, PendingAcquisitionDto[]> = {
    query: ListPendingAcquisitions,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['invoice_no', 'asc']] })).map(toPendingAcquisition)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<PendingAcquisitionDto>> = {
    query: PagePendingAcquisitions,
    access: READ,
    validate: pageInput,
    async handle({ grid }) {
      const found = await tablePage(
        table,
        { views: { open: [{ status: { in: openStates(PendingAcquisitionMachine) } }] }, orderBy: [['invoice_no', 'asc']] },
        grid,
        { invoiceNo: 'invoice_no', description: 'description' }
      )
      return { ...found, rows: found.rows.map(toPendingAcquisition) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PendingAcquisitionDto> = {
    query: GetPendingAcquisition,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Bekleyen edinim bulunamadı.'))
      return toPendingAcquisition(row)
    },
  }
  const limit: QueryHandlerRegistration<Record<string, never>, { directExpenseLimit: string }> = {
    query: GetPendingAcquisitionLimit,
    access: READ,
    async handle() {
      return { directExpenseLimit: (await loadSettings(settings)).directExpenseLimit }
    },
  }
  return [list, page, get, limit]
}

export function pendingAcquisitionCommandHandlers(table: ScopedTable<PendingAcquisitionRow>, refs: PendingAcquisitionRefs, cards: AcquisitionCards) {
  const create: CommandHandlerRegistration<PendingAcquisitionInput, PendingAcquisitionDto> = {
    command: CreatePendingAcquisition,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readPendingAcquisitionInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bekleyen edinim yalnızca alış faturasından düşer.'))
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: PendingAcquisitionRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        asset_id: null,
        status: PendingAcquisitionMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toPendingAcquisition(row)
    },
  }

  /** Fatura iptal edildi: karşılığı kalmayan edinim karta dönüştürülemez. Açılmış kart silinmez, kullanıcı uyarılır. */
  const cancelInvoice: CommandHandlerRegistration<{ vendorBillId: string; invoiceNo: string }, void> = {
    command: CancelInvoiceAcquisitions,
    access: CREATE,
    async handle({ vendorBillId, invoiceNo }, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bekleyen edinim yalnızca fatura iptaliyle kapanır.'))
      for (const { id } of await table.find({ vendor_bill_id: vendorBillId })) {
        const before = (await table.lockForUpdate({ id }))!
        if (before.status === 'carded' && before.asset_id)
          await ctx.activity.note('assets.asset', before.asset_id, sourceText('Uyarı: {invoiceNo} alış faturası iptal edildi; bu faturadan gelen edinim bedelini kontrol edin.', { invoiceNo }))
        if (before.status !== 'pending') continue
        const patch = { status: 'ignored', updated_at: ctx.now().toISOString() }
        const version = await table.updateVersioned({ id }, before.version, patch)
        ctx.audit.resource(RESOURCE, id, pendingAcquisitionChanges(before, { ...before, ...patch, version }))
        await ctx.activity.note(RESOURCE, id, sourceText('{invoiceNo} alış faturası iptal edildiği için yok sayıldı.', { invoiceNo }))
      }
    },
  }

  return [create, cancelInvoice, card(table, cards), transition(table, IgnorePendingAcquisition, 'ignore'), transition(table, RestorePendingAcquisition, 'restore')]
}
