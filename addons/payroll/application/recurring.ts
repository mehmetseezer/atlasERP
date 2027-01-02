/** Her ay süren ödeme ve kesintiler (ADR-0085): yol, yemek, sendika aidatı. Bordro hesabı bunları kendiliğinden ekler. */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { AddRecurringItems, DeleteRecurringItem, ListPayrollPeople, ListRecurringItems, RecurringBasisOptions, UpdateRecurringItem, type PayrollPersonDto, type RecurringBasis, type RecurringItemDto } from '../contracts/index.ts'
import { MONTH } from '../domain/calendar.ts'
import { tl } from '../domain/legal.ts'
import type { PayrollDeps } from './deps.ts'
import { monthPeople, requireAllPeople } from './timesheet-fill.ts'

const READ = { permission: 'payroll.recurring-item.read' } as const
const MANAGE = { permission: 'payroll.recurring-item.manage' } as const
const RESOURCE = 'payroll.recurring-item'
const AMOUNT = /^\d{1,13}([.,]\d{1,2})?$/
const MAX_PEOPLE = 2000

const readMonth = (r: InputReader, key: string, required = false) => r.text(key, { required, max: 7, pattern: MONTH, patternMessage: __('YYYY-AA biçiminde olmalı') }) || undefined
const readAmount = (r: InputReader) => (r.text('amount', { required: true, max: 20, pattern: AMOUNT, patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar') }) ?? '0').replace(',', '.')
const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

export function recurringHandlers(deps: PayrollDeps) {
  const { t } = deps
  const isUsed = async (id: string) => (await t.slipLines.count({ source_id: id })) > 0
  /** Bitişi, kaleminin yer aldığı son bordrodan önceye çekilemez. */
  async function lastUsed(id: string): Promise<string> {
    const slips = await Promise.all((await t.slipLines.find({ source_id: id })).map((l) => t.slips.findOne({ id: l.slip_id })))
    return slips.reduce((last, s) => (s && s.month > last ? s.month : last), '')
  }

  const people: QueryHandlerRegistration<Record<string, never>, readonly PayrollPersonDto[]> = {
    query: ListPayrollPeople,
    access: { permission: 'payroll.timesheet.read' },
    async handle(_input, ctx) {
      await requireAllPeople(ctx)
      return (await monthPeople(deps, localDate(ctx.now()).slice(0, 7))).map((p) => ({ employeeId: p.employeeId, number: p.number, name: p.name, department: p.department }))
    },
  }
  const list: QueryHandlerRegistration<Record<string, never>, readonly RecurringItemDto[]> = {
    query: ListRecurringItems,
    access: READ,
    async handle() {
      const [rows, items] = await Promise.all([t.recurringItems.find({}, { orderBy: [['from_month', 'desc']] }), t.items.find()])
      const byId = new Map(items.map((i) => [i.id, i]))
      const names = new Map(await Promise.all([...new Set(rows.map((r) => r.employee_id))].map(async (id) => [id, await deps.s.employeeName(id)] as const)))
      return Promise.all(
        rows.map(async (r): Promise<RecurringItemDto> => ({
          id: r.id,
          employeeId: r.employee_id,
          employeeName: names.get(r.employee_id) ?? '',
          itemId: r.item_id,
          itemName: byId.get(r.item_id)?.name ?? '',
          kind: byId.get(r.item_id)?.kind as RecurringItemDto['kind'],
          amount: r.amount,
          basis: r.basis as RecurringBasis,
          fromMonth: r.from_month,
          toMonth: r.to_month,
          note: r.note,
          isUsed: await isUsed(r.id),
          version: r.version,
        }))
      )
    },
  }

  interface Add {
    readonly employeeIds: readonly string[]
    readonly itemId: string
    readonly amount: string
    readonly basis: RecurringBasis
    readonly fromMonth: string
    readonly toMonth: string | undefined
    readonly note: string
  }
  const add: CommandHandlerRegistration<Add, { added: number; skipped: readonly string[] }> = {
    command: AddRecurringItems as never,
    access: MANAGE,
    validate(raw) {
      const r = new InputReader(raw)
      const ids = (raw as { employeeIds?: unknown } | null)?.employeeIds
      const employeeIds = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === 'string' && ID.test(x)))] : []
      if (!employeeIds.length) r.issues.push({ path: 'employeeIds', message: __('en az bir personel seçin') })
      if (employeeIds.length > MAX_PEOPLE) r.issues.push({ path: 'employeeIds', message: __('en çok {max} kişi seçilebilir', { max: MAX_PEOPLE }) })
      const basis = (r.text('basis', { required: true }) ?? '') as RecurringBasis
      if (basis && !RecurringBasisOptions.some((o) => o.value === basis)) r.issues.push({ path: 'basis', message: __('listeden bir değer seçin') })
      const value = {
        employeeIds,
        itemId: r.text('itemId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? '',
        amount: readAmount(r),
        basis,
        fromMonth: readMonth(r, 'fromMonth', true) ?? '',
        toMonth: readMonth(r, 'toMonth'),
        note: r.text('note', { max: 200 }) ?? '',
      }
      if (value.toMonth && value.toMonth < value.fromMonth) r.issues.push({ path: 'toMonth', message: __('başlangıçtan önce olamaz') })
      r.done()
      return value
    },
    async handle(x, ctx) {
      const item = await t.items.findOne({ id: x.itemId })
      if (!item || item.is_active !== 1) throw invalid('itemId', item ? __('etkin değil') : __('kayıt bulunamadı'))
      if (tl(x.amount).isZero()) throw invalid('amount', __('sıfırdan büyük olmalı'))
      if (item.kind === 'deduction' && x.basis !== 'fixed') throw invalid('basis', __('kesinti her ay aynı tutar olur'))
      const closed = await t.periods.select({ where: { month: { from: x.fromMonth }, status: { not: 'open' } }, orderBy: [['month', 'desc']], limit: 1 })
      if (closed[0]) throw invalid('fromMonth', __('{month} bordrosu hesaplanmış; sonraki bir aydan başlatın', { month: closed[0].month }))
      const names = new Map(await Promise.all(x.employeeIds.map(async (id) => [id, await deps.s.employeeName(id)] as const)))
      const same = await t.recurringItems.find({ item_id: item.id })
      const skipped: string[] = []
      const now = ctx.now().toISOString()
      let added = 0
      for (const employeeId of x.employeeIds) {
        const clash = same.find((r) => r.employee_id === employeeId && (!r.to_month || r.to_month >= x.fromMonth) && (!x.toMonth || r.from_month <= x.toMonth))
        if (clash) {
          skipped.push(__('{name}: {item} {month} ayından beri sürüyor', { name: names.get(employeeId)!, item: item.name, month: clash.from_month }))
          continue
        }
        const id = ctx.newId()
        await t.recurringItems.insert({ id, company_id: ctx.companyId!, employee_id: employeeId, item_id: item.id, amount: tl(x.amount).toDecimalString(), basis: x.basis, from_month: x.fromMonth, to_month: x.toMonth ?? null, note: x.note, version: 1, created_at: now, updated_at: now })
        ctx.audit.resource(RESOURCE, id)
        added++
      }
      return { added, skipped }
    },
  }
  interface Update {
    readonly id: string
    readonly version: number
    readonly amount: string
    readonly toMonth: string | undefined
    readonly note: string
  }
  const update: CommandHandlerRegistration<Update, void> = {
    command: UpdateRecurringItem as never,
    access: MANAGE,
    validate(raw) {
      const r = new InputReader(raw)
      const value = { id: r.text('id', { required: true, pattern: ID }) ?? '', version: r.int('version', { required: true, min: 1 }) ?? 0, amount: readAmount(r), toMonth: readMonth(r, 'toMonth'), note: r.text('note', { max: 200 }) ?? '' }
      r.done()
      return value
    },
    async handle(x, ctx) {
      const row = await t.recurringItems.lockForUpdate({ id: x.id })
      if (!row) throw new NotFoundError(__('Sürekli ödeme bulunamadı.'))
      const used = await lastUsed(row.id)
      if (tl(x.amount).isZero()) throw invalid('amount', __('sıfırdan büyük olmalı'))
      if (used && !tl(x.amount).equals(tl(row.amount))) throw invalid('amount', __('bordroda kullanılmış; bu kaydı bitirip yeni tutarla yenisini açın'))
      if (x.toMonth && x.toMonth < (used || row.from_month)) throw invalid('toMonth', used ? __('{month} bordrosunda yer aldı; bitiş bu aydan önce olamaz', { month: used }) : __('başlangıçtan önce olamaz'))
      const clash = (await t.recurringItems.find({ employee_id: row.employee_id, item_id: row.item_id })).find((r) => r.id !== row.id && r.from_month > row.from_month && (!x.toMonth || r.from_month <= x.toMonth))
      if (clash) throw invalid('toMonth', __('{month} ayında yenisi başlıyor; bitiş ondan önce olmalı', { month: clash.from_month }))
      await t.recurringItems.updateVersioned({ id: row.id }, x.version, { amount: tl(x.amount).toDecimalString(), to_month: x.toMonth ?? null, note: x.note, updated_at: ctx.now().toISOString() })
      ctx.audit.resource(RESOURCE, row.id)
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteRecurringItem,
    access: MANAGE,
    validate(raw) {
      const r = new InputReader(raw)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      if (!(await t.recurringItems.lockForUpdate({ id }))) throw new NotFoundError(__('Sürekli ödeme bulunamadı.'))
      if (await isUsed(id)) throw new ConflictError(__('Bordroda kullanılmış; silmek yerine bitiş ayı yazın.'))
      await t.recurringItems.delete({ id })
      ctx.audit.resource(RESOURCE, id)
    },
  }
  return { queries: [people, list], commands: [add, update, remove] }
}
