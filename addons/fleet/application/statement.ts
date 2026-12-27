/**
 * Yakıt kartı ekstresi (iş kuralı 4, kabul 4). Biçimi bozuk satır varsa dosyanın tamamı reddedilir. Plakası eşleşen satır
 * yakıt kaydına döner; eşleşmeyen ya da kurala takılan satır nedeniyle birlikte bekleyen listede kalır.
 */
import { ConflictError, ValidationError, __, sourceText } from '@atlas/kernel'
import { compareDecimals, InputReader, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { ImportFuelStatement, type CardLineInput, type FuelLogInput, type StatementImportDto, type StatementImportInput } from '../contracts/index.ts'
import { normalizePlate } from '../domain/plate.ts'
import { readStatement, STATEMENT_COLUMNS, type StatementLine } from '../domain/statement.ts'
import type { CardLineRow, PostLine } from './card-line.ts'
import type { FleetDeps } from './deps.ts'
import { openFuelLog, type FuelLogRefs } from './fuel-log.ts'
import { fuelRules } from './record-rules.ts'
import type { RecordRules } from './rules.ts'
import { loadSettings } from './settings.ts'
import { visibleVehicle } from './vehicle.ts'

/** Ekranın şablonu ve sütun açıklaması için */
export const statementColumnLabels = (): string[] => STATEMENT_COLUMNS.map((c) => __(c.label))

const MAX_ROWS = 2000
const NO_VEHICLE = sourceText('plaka hiçbir araçla eşleşmiyor')

/** Elle girilen ya da düzeltilen satır da plakasından eşleşir. */
export const cardLineRules = ({ t }: FleetDeps): RecordRules<CardLineInput, CardLineRow> => ({
  async write(input, ctx) {
    const plate = normalizePlate(input.plate)
    const found = input.vehicleId ? await t.vehicles.findOne({ id: input.vehicleId }) : await t.vehicles.findOne({ plate })
    const vehicle = found && (await visibleVehicle(ctx))(found) ? found : undefined
    return { plate: plate || input.plate, vehicle_id: vehicle?.id ?? null, problem: vehicle ? '' : NO_VEHICLE }
  },
})

/** Ekstre dolumun tam olup olmadığını söylemez; km'si girilen kart dolumu tam sayılır, gerekirse kayıtta düzeltilir. */
export const postCardLine =
  (deps: FleetDeps, refs: FuelLogRefs): PostLine =>
  async (ctx, line, vehicleId) => {
    const input: FuelLogInput = {
      vehicleId,
      fueledOn: line.fueled_on,
      liters: line.liters,
      amount: line.amount,
      ...(line.odometer === null ? {} : { odometer: line.odometer }),
      fullTank: true,
      station: line.station,
      cardNo: line.card_no,
      receiptNo: line.receipt_no,
      note: line.statement ? sourceText('Ekstre: {statement}', { statement: line.statement }).slice(0, 200) : '',
    }
    return (await openFuelLog(deps.t.fuelLogs, refs, fuelRules(deps), input, ctx)).id
  }

const sameLine = (line: StatementLine, plate: string) => (r: CardLineRow) =>
  r.plate === plate &&
  r.fueled_on === line.fueledOn &&
  compareDecimals(r.liters, line.liters) === 0 &&
  compareDecimals(r.amount, line.amount) === 0 &&
  r.receipt_no === line.receiptNo &&
  r.odometer === (line.odometer ?? null)

export function statementCommandHandlers(deps: FleetDeps, refs: FuelLogRefs) {
  const { t } = deps
  const post = postCardLine(deps, refs)
  /** Kural hatası yazmadan önce verilir; satır nedeniyle bekler. */
  async function tryPost(ctx: HandlerContext, row: CardLineRow): Promise<Partial<CardLineRow>> {
    if (!row.vehicle_id) return { problem: NO_VEHICLE }
    try {
      return { status: 'posted', problem: '', fuel_log_id: await post(ctx, row, row.vehicle_id) }
    } catch (error) {
      if (!(error instanceof ValidationError) && !(error instanceof ConflictError)) throw error
      const issues = error instanceof ValidationError ? error.issues.map((i) => i.message) : []
      return { problem: (issues.join('; ') || error.message).slice(0, 200) }
    }
  }
  const importStatement: CommandHandlerRegistration<StatementImportInput, StatementImportDto> = {
    command: ImportFuelStatement,
    access: { permission: 'fleet.card-line.import' },
    validate(input) {
      const r = new InputReader(input)
      const fileName = r.text('fileName', { required: true, max: 200 }) ?? ''
      const table = (input as { table?: unknown } | null)?.table
      r.done()
      if (!Array.isArray(table) || !table.every((row) => Array.isArray(row) && row.every((c) => typeof c === 'string'))) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'table', message: __('metin hücrelerinden oluşmalı') }])
      if (table.length < 2) throw new ValidationError(__('Dosyada aktarılacak satır yok.'))
      if (table.length - 1 > MAX_ROWS) throw new ValidationError(__('Bir dosyada en çok {MAX_ROWS} satır aktarılabilir ({count}).', { MAX_ROWS, count: table.length - 1 }))
      return { fileName, table: table as string[][] }
    },
    async handle(input, ctx) {
      const { lines, issues } = readStatement(input.table, (await loadSettings(t.settings)).cardColumns === 'order')
      if (issues.length) return { posted: 0, pending: 0, skipped: 0, errors: issues }
      const visible = await visibleVehicle(ctx)
      const vehicles = new Map((await t.vehicles.find()).filter(visible).map((v) => [v.plate, v.id]))
      const known = await t.cardLines.find()
      // Aynı dosyada birebir aynı iki satır iki ayrı dolumdur; yalnızca önceden kayıtlı olanlar atlanır.
      const matched = new Set<string>()
      const count = { posted: 0, pending: 0, skipped: 0 }
      const now = ctx.now().toISOString()
      // Km zinciri tarih sırasıyla kurulur.
      for (const line of [...lines].sort((a, b) => a.fueledOn.localeCompare(b.fueledOn) || (a.odometer ?? 0) - (b.odometer ?? 0))) {
        const plate = normalizePlate(line.plate) || line.plate
        const old = known.find((r) => !matched.has(r.id) && sameLine(line, plate)(r))
        if (old) {
          matched.add(old.id)
          count.skipped++
          continue
        }
        const row: CardLineRow = {
          id: ctx.newId(),
          company_id: ctx.companyId!,
          plate,
          vehicle_id: vehicles.get(plate) ?? null,
          fueled_on: line.fueledOn,
          liters: line.liters,
          amount: line.amount,
          odometer: line.odometer ?? null,
          station: line.station,
          card_no: line.cardNo,
          receipt_no: line.receiptNo,
          problem: '',
          statement: input.fileName,
          fuel_log_id: null,
          status: 'pending',
          version: 1,
          created_at: now,
          updated_at: now,
        }
        Object.assign(row, await tryPost(ctx, row))
        await t.cardLines.insert(row)
        count[row.status === 'posted' ? 'posted' : 'pending']++
      }
      ctx.audit.resource('fleet.fuel-statement', input.fileName)
      return { ...count, errors: [] }
    },
  }
  return [importStatement]
}
