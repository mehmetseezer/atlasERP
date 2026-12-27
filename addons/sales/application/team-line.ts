/**
 * Satış ekipleri: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/team.ts içindedir.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type TeamLineDto, type TeamLineInput } from '../contracts/index.ts'

export type TeamLineRow = {
  id: string
  company_id: string
  team_id: string
  sequence: number
  user_id: string
}

const MAX_LINES = 500

function toTeamLine(r: TeamLineRow): TeamLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    userId: r.user_id,
  }
  return line
}

export const findTeamLines = async (table: ScopedTable<TeamLineRow>, teamId: string): Promise<TeamLineDto[]> =>
  (await table.find({ team_id: teamId }, { orderBy: [['sequence', 'asc']] })).map(toTeamLine)

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readTeamLines(input: unknown, r: InputReader): TeamLineInput[] {
  const raw = (input as { lines?: unknown } | null | undefined)?.lines
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('satır listesi olmalı') })
    return []
  }
  if (raw.length > MAX_LINES) {
    r.issues.push({ path: 'lines', message: __('en çok {MAX_LINES} satır olabilir', { MAX_LINES }) })
    return []
  }
  return raw.map((item: unknown, i) => {
    const line = new InputReader(item)
    const value = readTeamLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readTeamLine(r: InputReader): TeamLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const userId = r.text('userId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  return {
    ...(id ? { id } : {}),
    userId: userId as string,
  }
}

const columnsOf = (input: TeamLineInput) => ({
  user_id: input.userId,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveTeamLines(
  table: ScopedTable<TeamLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  teamId: string,
  input: readonly TeamLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ team_id: teamId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, team_id: teamId, ...values })
  }
  for (const id of old) await table.delete({ id })
}

/** Satırdaki bağlı kaydı kimliğiyle bulur (infrastructure/adapters/team-line-refs.ts). */
export interface TeamLineRefs {
  userId(id: string): Promise<unknown>
}

/** Satırlardaki bağlantılar var olan kayıtları göstermeli; kayıtlı satırda yalnızca değişen bağlantı denetlenir. */
export async function assertTeamLineRefs(
  refs: TeamLineRefs,
  input: readonly TeamLineInput[],
  before: readonly TeamLineRow[] = []
): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const known = new Map<string, boolean>()
  for (const [i, line] of input.entries()) {
    const old = line.id ? before.find((r) => r.id === line.id) : undefined
    const links = [
      { field: 'userId', value: line.userId, old: old?.user_id, find: refs.userId },
    ]
    for (const { field, value, old: saved, find } of links) {
      if (!value || value === saved) continue
      const key = `${field}:${value}`
      if (!known.has(key)) {
        const found = await find(value).catch((error: unknown) => {
          if (error instanceof NotFoundError) return undefined
          throw error
        })
        known.set(key, !!found)
      }
      if (!known.get(key)) issues.push({ path: `lines.${i}.${field}`, message: __('kayıt bulunamadı') })
    }
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}
