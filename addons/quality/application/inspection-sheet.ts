/** Muayenenin ölçüm sayfası: özellikler plandan kopyalanır, sonuçlar limitlere göre değerlendirilir (iş kuralları 3, 4, 9). */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  FillInspectionResults,
  GetInspectionSheet,
  SaveInspectionResults,
  type InspectionSheetDto,
  type MeasurementDto,
  type PlanLineKind,
  type ResultInput,
} from '../contracts/index.ts'
import { evaluate, optionsOf } from '../domain/measurement.ts'
import { sampleOf, type SamplePlan, type Sampling } from '../domain/sampling.ts'
import type { QualityDeps } from './deps.ts'
import type { CharacteristicRow, InspectionRow, PlanRow, ResultRow } from './rows.ts'

const READ = { permission: 'quality.inspection.read' } as const
const UPDATE = { permission: 'quality.inspection.update' } as const
const RESOURCE = 'quality.inspection'
const PAGE = 25

/** Planın örnekleme kuralına göre numune ve kabul sayısı */
export async function planSample(deps: QualityDeps, plan: PlanRow, qty: string): Promise<SamplePlan> {
  const rows = plan.aql_table_id ? await deps.t.aqlTableLines.find({ aql_table_id: plan.aql_table_id }, { orderBy: [['sequence', 'asc']] }) : []
  return sampleOf(
    plan.sampling as Sampling,
    qty,
    plan.sample_value,
    rows.map((r) => ({ lotFrom: r.lot_from, lotTo: r.lot_to, sampleSize: r.sample_size, acceptNumber: r.accept_number }))
  )
}

/** Plan sonradan değişse de muayene açıldığı günkü limitlerle değerlendirilir. */
export async function copyCharacteristics(deps: QualityDeps, ctx: HandlerContext, inspectionId: string, planId: string): Promise<void> {
  await clearSheet(deps, inspectionId)
  for (const l of await deps.t.planLines.find({ plan_id: planId }, { orderBy: [['sequence', 'asc']] }))
    await deps.t.characteristics.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      inspection_id: inspectionId,
      sequence: l.sequence,
      name: l.name,
      kind: l.kind,
      unit: l.unit,
      nominal: l.nominal,
      lower_limit: l.lower_limit,
      upper_limit: l.upper_limit,
      choices: l.choices,
      accepted: l.accepted,
      critical: l.critical,
      instrument_id: null,
    })
}

export async function clearSheet(deps: QualityDeps, inspectionId: string): Promise<void> {
  await deps.t.results.delete({ inspection_id: inspectionId })
  await deps.t.characteristics.delete({ inspection_id: inspectionId })
}

export const hasResults = async (deps: QualityDeps, inspectionId: string): Promise<boolean> => (await deps.t.results.count({ inspection_id: inspectionId })) > 0

/** Karar için sayılar: girilmemiş ölçüm, uygun olmayan numune, kritik özellikte uygun olmayan numune */
export async function sheetTotals(deps: QualityDeps, inspection: Pick<InspectionRow, 'id' | 'sample_size'>) {
  const characteristics = await deps.t.characteristics.find({ inspection_id: inspection.id }, { orderBy: [['sequence', 'asc']] })
  const results = await deps.t.results.find({ inspection_id: inspection.id })
  const critical = new Set(characteristics.filter((c) => c.critical === 1).map((c) => c.id))
  const failed = results.filter((r) => r.passed !== 1)
  return {
    characteristics,
    results,
    missing: characteristics.length * (inspection.sample_size ?? 0) - results.length,
    defects: new Set(failed.map((r) => r.sample_no)).size,
    criticalDefects: new Set(failed.filter((r) => critical.has(r.characteristic_id)).map((r) => r.sample_no)).size,
  }
}

const toResult = (r: ResultRow): MeasurementDto => ({ value: r.value, passed: r.passed === 1, note: r.note })
const limitsOf = (c: CharacteristicRow) => ({ kind: c.kind, lowerLimit: c.lower_limit, upperLimit: c.upper_limit, choices: c.choices, accepted: c.accepted })

export function sheetQueryHandlers(deps: QualityDeps) {
  const get: QueryHandlerRegistration<{ readonly id: string; readonly page?: number }, InspectionSheetDto> = {
    query: GetInspectionSheet,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const page = r.int('page', { min: 1 })
      r.done()
      return { id, ...(page ? { page } : {}) }
    },
    async handle(input) {
      const inspection = await deps.t.inspections.findOne({ id: input.id })
      if (!inspection) throw new NotFoundError(__('Muayene bulunamadı.'))
      const totals = await sheetTotals(deps, inspection)
      const sampleSize = inspection.sample_size ?? 0
      const pages = Math.max(1, Math.ceil(sampleSize / PAGE))
      const page = Math.min(input.page ?? 1, pages)
      const byCell = new Map(totals.results.map((r) => [`${r.characteristic_id}|${r.sample_no}`, r]))
      const first = (page - 1) * PAGE + 1
      return {
        characteristics: totals.characteristics.map((c) => ({
          id: c.id,
          name: c.name,
          kind: c.kind as PlanLineKind,
          unit: c.unit,
          nominal: c.nominal,
          lowerLimit: c.lower_limit,
          upperLimit: c.upper_limit,
          options: optionsOf(c.choices),
          accepted: optionsOf(c.accepted),
          critical: c.critical === 1,
          instrumentId: c.instrument_id,
        })),
        samples: Array.from({ length: Math.min(PAGE, sampleSize - first + 1) }, (_, i) => ({
          no: first + i,
          cells: totals.characteristics.map((c) => {
            const found = byCell.get(`${c.id}|${first + i}`)
            return found ? toResult(found) : null
          }),
        })),
        page,
        pages,
        sampleSize,
        acceptNumber: inspection.accept_number ?? 0,
        missing: totals.missing,
        defects: totals.defects,
        criticalDefects: totals.criticalDefects,
      }
    },
  }
  return [get]
}

async function running(deps: QualityDeps, id: string): Promise<InspectionRow> {
  const inspection = await deps.t.inspections.lockForUpdate({ id })
  if (!inspection) throw new NotFoundError(__('Muayene bulunamadı.'))
  if (inspection.status !== 'in_progress') throw new ValidationError(__('Ölçüm yalnızca süren muayeneye girilir; önce muayeneyi başlatın.'), [])
  return inspection
}

export function sheetCommandHandlers(deps: QualityDeps) {
  const save: CommandHandlerRegistration<
    { readonly id: string; readonly results: readonly ResultInput[]; readonly instruments?: ReadonlyArray<{ readonly characteristicId: string; readonly instrumentId?: string }> },
    { readonly saved: number }
  > = {
    command: SaveInspectionResults,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const list = (key: 'results' | 'instruments'): unknown[] => {
        const raw = (input as Record<string, unknown> | null)?.[key] ?? []
        if (Array.isArray(raw) && raw.length <= 5000) return raw
        r.issues.push({ path: key, message: __('en çok 5000 öğelik liste olmalı') })
        return []
      }
      const results = list('results').map((x, i) => {
        const lr = new InputReader(x ?? {})
        const line = {
          characteristicId: lr.text('characteristicId', { required: true, pattern: ID }) ?? '',
          sampleNo: lr.int('sampleNo', { required: true, min: 1 }) ?? 0,
          value: (lr.text('value', { max: 200 }) ?? '').trim(),
          ...(lr.has('note') ? { note: lr.text('note', { max: 500 }) ?? '' } : {}),
        }
        r.absorb(`results.${i}`, lr)
        return line
      })
      const instruments = list('instruments').map((x, i) => {
        const lr = new InputReader(x ?? {})
        const characteristicId = lr.text('characteristicId', { required: true, pattern: ID }) ?? ''
        const instrumentId = lr.text('instrumentId', { pattern: ID }) || undefined
        r.absorb(`instruments.${i}`, lr)
        return { characteristicId, ...(instrumentId ? { instrumentId } : {}) }
      })
      r.done()
      return { id, results, instruments }
    },
    async handle(input, ctx) {
      const inspection = await running(deps, input.id)
      const byId = new Map((await deps.t.characteristics.find({ inspection_id: inspection.id })).map((c) => [c.id, c]))
      const issues: Array<{ path: string; message: string }> = []
      await saveInstruments(deps, ctx, byId, input.instruments ?? [], issues)
      const old = new Map((await deps.t.results.find({ inspection_id: inspection.id })).map((r) => [`${r.characteristic_id}|${r.sample_no}`, r]))
      let saved = 0
      for (const [i, line] of input.results.entries()) {
        const c = byId.get(line.characteristicId)
        const path = `results.${i}.value`
        if (!c || line.sampleNo > (inspection.sample_size ?? 0)) {
          issues.push({ path, message: __('bu muayenede olmayan özellik ya da numune') })
          continue
        }
        const key = `${c.id}|${line.sampleNo}`
        const before = old.get(key)
        if (!line.value) {
          if (before) await deps.t.results.delete({ id: before.id })
          old.delete(key)
          continue
        }
        const result = evaluate(limitsOf(c), line.value)
        if ('problem' in result) {
          issues.push({ path, message: __('{name}, numune {sampleNo}: {problem}', { name: c.name, sampleNo: line.sampleNo, problem: result.problem }) })
          continue
        }
        const values = { value: result.value, passed: result.passed ? 1 : 0, note: line.note ?? before?.note ?? '' }
        if (before) await deps.t.results.update({ id: before.id }, values)
        else {
          const row = { id: ctx.newId(), company_id: ctx.companyId!, inspection_id: inspection.id, characteristic_id: c.id, sample_no: line.sampleNo, ...values }
          await deps.t.results.insert(row)
          old.set(key, row)
        }
        saved++
      }
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      ctx.audit.resource(RESOURCE, inspection.id)
      return { saved }
    },
  }

  const fill: CommandHandlerRegistration<{ readonly id: string }, { readonly saved: number }> = {
    command: FillInspectionResults,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const inspection = await running(deps, input.id)
      const { characteristics, results } = await sheetTotals(deps, inspection)
      const done = new Set(results.map((r) => `${r.characteristic_id}|${r.sample_no}`))
      let saved = 0
      for (const c of characteristics.filter((x) => x.kind === 'pass_fail'))
        for (let no = 1; no <= (inspection.sample_size ?? 0); no++) {
          if (done.has(`${c.id}|${no}`)) continue
          await deps.t.results.insert({ id: ctx.newId(), company_id: ctx.companyId!, inspection_id: inspection.id, characteristic_id: c.id, sample_no: no, value: 'yes', passed: 1, note: '' })
          saved++
        }
      ctx.audit.resource(RESOURCE, inspection.id)
      return { saved }
    },
  }
  return [save, fill]
}

async function saveInstruments(
  deps: QualityDeps,
  ctx: HandlerContext,
  characteristics: ReadonlyMap<string, CharacteristicRow>,
  chosen: ReadonlyArray<{ readonly characteristicId: string; readonly instrumentId?: string }>,
  issues: Array<{ path: string; message: string }>
): Promise<void> {
  const today = localDate(ctx.now())
  for (const [i, line] of chosen.entries()) {
    const c = characteristics.get(line.characteristicId)
    const path = `instruments.${i}.instrumentId`
    if (!c) {
      issues.push({ path, message: __('bu muayenede olmayan özellik') })
      continue
    }
    if ((line.instrumentId ?? null) === c.instrument_id) continue
    if (line.instrumentId) {
      const instrument = await deps.t.instruments.findOne({ id: line.instrumentId })
      if (!instrument || instrument.active !== 1) {
        issues.push({ path, message: __('ölçüm aleti bulunamadı ya da pasif') })
        continue
      }
      if (!instrument.next_due_on || instrument.next_due_on < today) {
        issues.push({ path, message: __('{code} kalibrasyonu {next_due_on}; muayenede kullanılamaz', { code: instrument.code, next_due_on: instrument.next_due_on ? __('geçmiş') : __('yapılmamış') }) })
        continue
      }
    }
    await deps.t.characteristics.update({ id: c.id }, { instrument_id: line.instrumentId ?? null })
  }
}
