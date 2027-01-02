/**
 * Hasar ve eksik mal: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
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
  CreateClaim,
  DeleteClaim,
  GetClaim,
  ListClaims,
  PageClaims,
  UpdateClaim,
  AcceptClaim,
  SettleClaim,
  RejectClaim,
  ClaimMachine,
  type ClaimStatus,
  type ClaimKind,
  type ClaimLiable,
  type ClaimDto,
  type ClaimInput,
} from '../contracts/index.ts'

export type ClaimRow = {
  id: string
  company_id: string
  number: string
  order_id: string
  kind: string
  found_on: string
  description: string
  claim_amount: string | null
  agreed_amount: string | null
  liable: string
  recover_amount: string | null
  policy_no: string
  owner_id: string
  invoice_id: string | null
  close_reason: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.claim.read' } as const
const CREATE = { permission: 'logistics.claim.create' } as const
const UPDATE = { permission: 'logistics.claim.update' } as const
const DELETE = { permission: 'logistics.claim.delete' } as const
const RESOURCE = 'logistics.claim'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ClaimSequence = translated({
  code: RESOURCE,
  pattern: 'HK-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Hasar kaydı',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toClaim(r: ClaimRow): ClaimDto {
  return {
    id: r.id,
    number: r.number,
    orderId: r.order_id,
    kind: r.kind as ClaimKind,
    foundOn: r.found_on,
    description: r.description,
    claimAmount: r.claim_amount,
    agreedAmount: r.agreed_amount,
    liable: r.liable as ClaimLiable,
    recoverAmount: r.recover_amount,
    policyNo: r.policy_no,
    ownerId: r.owner_id,
    invoiceId: r.invoice_id,
    closeReason: r.close_reason,
    notes: r.notes,
    status: r.status as ClaimStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readClaimInput(r: InputReader): ClaimInput {
  const orderId = r.text('orderId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const kind = r.text('kind', { required: true, pattern: /^(damaged|short|lost|late|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const foundOn = r.text('foundOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const description = r.text('description', { required: true, max: 200 }) ?? ''
  const claimAmount = r.text('claimAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('claimAmount', claimAmount, { min: '0' })
  const agreedAmount = r.text('agreedAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('agreedAmount', agreedAmount, { min: '0' })
  const liable = r.text('liable', { required: true, pattern: /^(unknown|carrier|insurer|us)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const recoverAmount = r.text('recoverAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('recoverAmount', recoverAmount, { min: '0' })
  const policyNo = r.text('policyNo', { max: 200 }) ?? ''
  const ownerId = r.text('ownerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    orderId: orderId as string,
    kind: kind as ClaimKind,
    foundOn: foundOn as string,
    description,
    ...(claimAmount !== undefined ? { claimAmount } : {}),
    ...(agreedAmount !== undefined ? { agreedAmount } : {}),
    liable: liable as ClaimLiable,
    ...(recoverAmount !== undefined ? { recoverAmount } : {}),
    policyNo,
    ownerId: ownerId as string,
    notes,
  }
}

const columnsOf = (input: ClaimInput) => ({
    order_id: input.orderId,
    kind: input.kind,
    found_on: input.foundOn,
    description: input.description,
    claim_amount: input.claimAmount ?? null,
    agreed_amount: input.agreedAmount ?? null,
    liable: input.liable,
    recover_amount: input.recoverAmount ?? null,
    policy_no: input.policyNo ?? '',
    owner_id: input.ownerId,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/claim-refs.ts). */
export interface ClaimRefs {
  orderId(id: string): Promise<unknown>
  ownerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: ClaimRefs, input: ClaimInput, before?: ClaimRow, me?: string | null) {
  const links = [
    { path: 'orderId', value: input.orderId, old: before?.order_id, find: refs.orderId },
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.ownerId(id)) },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Geçmişte görünen alan farkı */
export const claimChanges = (before: ClaimRow, after: ClaimRow) =>
  auditDiff({ ...toClaim(before) }, { ...toClaim(after) }, ['orderId', 'kind', 'foundOn', 'description', 'claimAmount', 'agreedAmount', 'liable', 'recoverAmount', 'policyNo', 'ownerId', 'invoiceId', 'closeReason', 'notes', 'status'])

const statusLabel = (id: string) => ClaimMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: ClaimRow) {
  if (!(ClaimMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: ClaimRow) {
  if (row.status !== ClaimMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(ClaimMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof ClaimMachine.transitions)[number]['id'], (r: InputReader) => Partial<ClaimRow>>> = {
  'accept': (r) => {
    const agreedAmount = r.text('agreedAmount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
    r.range('agreedAmount', agreedAmount, { min: '0' })
    return {
      agreed_amount: agreedAmount as string,
    }
  },
  'reject': (r) => {
    const closeReason = r.text('closeReason', { required: true, max: 200 }) ?? ''
    return {
      close_reason: closeReason,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<ClaimRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<ClaimRow>,
  command: CommandHandlerRegistration<StepInput, ClaimDto>['command'],
  id: (typeof ClaimMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, ClaimDto> {
  const step = ClaimMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `logistics.claim.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const asked = ASKED[id]?.(r)
      r.done()
      return { id: recordId, version, ...(asked ? { asked } : {}) }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Hasar kaydı bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { ...input.asked, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ClaimRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, claimChanges(before, after))
      return toClaim(after)
    },
  }
}

export function claimQueryHandlers(table: ScopedTable<ClaimRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ClaimDto[]> = {
    query: ListClaims,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['found_on', 'desc']] })).map(toClaim)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ClaimDto>> = {
    query: PageClaims,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(ClaimMachine) } }] }, orderBy: [['found_on', 'desc']] },
        grid,
        { number: 'number', orderId: 'order_id' }
      )
      return { ...found, rows: found.rows.map(toClaim) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ClaimDto> = {
    query: GetClaim,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Hasar kaydı bulunamadı.'))
      return toClaim(row)
    },
  }
  return [list, page, get]
}

export function claimCommandHandlers(table: ScopedTable<ClaimRow>, refs: ClaimRefs) {
  const create: CommandHandlerRegistration<ClaimInput, ClaimDto> = {
    command: CreateClaim,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readClaimInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: ClaimRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ClaimSequence.code),
        ...columnsOf(input),
        invoice_id: null,
        close_reason: '',
        status: ClaimMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toClaim(row)
    },
  }

  const update: CommandHandlerRegistration<ClaimInput & { id: string; version: number }, ClaimDto> = {
    command: UpdateClaim,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readClaimInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Hasar kaydı bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ClaimRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, claimChanges(before, after))
      return toClaim(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteClaim,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Hasar kaydı bulunamadı.'))
      assertDeletable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, AcceptClaim, 'accept'), transition(table, SettleClaim, 'settle'), transition(table, RejectClaim, 'reject')]
}
