import { ConflictError, NotFoundError, ValidationError, type IdGenerator, type ValidationIssue, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import {
  CUSTOM_FIELD_TYPES,
  type CustomFieldAccess,
  type CustomFieldDefinition,
  type CustomFieldDefinitionInput,
  type CustomFieldOption,
  type CustomFieldTarget,
  type CustomFieldType,
  type CustomFieldValue,
  type CustomFieldValues,
} from '@atlas/sdk'

const RESOURCE = /^[a-z][a-z0-9_-]*\.[a-z0-9][a-z0-9_.-]{0,63}$/
const CODE = /^[a-z][a-z0-9_]{0,39}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_OPTIONS = 100
const DEFAULT_MAX_LENGTH: Partial<Record<CustomFieldType, number>> = { text: 255, longtext: 4000 }
const LENGTH_LIMIT: Partial<Record<CustomFieldType, number>> = { text: 1000, longtext: 10_000 }
const DEFAULT_SCALE = 2

interface DefinitionRow {
  id: string
  company_id: string
  resource_type: string
  code: string
  label: string
  type: CustomFieldType
  required: number
  filterable: number
  options: string | null
  min_value: number | null
  max_value: number | null
  max_length: number | null
  scale: number | null
  link_type: string | null
  help: string | null
  sequence: number
  is_active: number
  version: number
}

interface ValueRow {
  field_id: string
  seq: number
  value_text: string | null
  value_int: number | null
  value_date: string | null
}

/** Yazılacak tipli değer satırları; boş dizi alanı temizler. */
type Stored = Array<{ text: string | null; int: number | null; date: string | null }>

const toDefinition = (r: DefinitionRow): CustomFieldDefinition => ({
  id: r.id,
  resourceType: r.resource_type,
  code: r.code,
  label: r.label,
  type: r.type,
  required: r.required === 1,
  filterable: r.filterable === 1,
  options: r.options ? (JSON.parse(r.options) as CustomFieldOption[]) : [],
  min: r.min_value,
  max: r.max_value,
  maxLength: r.max_length,
  scale: r.scale,
  linkType: r.link_type,
  help: r.help,
  sequence: r.sequence,
  active: r.is_active === 1,
  version: r.version,
})

function validDate(value: string): boolean {
  if (!DATE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value)
}

const isEmpty = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0)

/** "1.250,50", "1250.5", 1250.5 → küçük birim (ölçek basamaklı tam sayı). Geçersizse undefined. */
export function parseDecimal(value: unknown, scale: number): number | undefined {
  let text: string
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return undefined
    text = value.toFixed(scale)
  } else if (typeof value === 'string') {
    text = value.replace(/\s/g, '')
    if (text.includes(',') && text.includes('.')) text = text.replace(/\./g, '').replace(',', '.')
    else if (text.includes(',')) text = text.replace(',', '.')
  } else return undefined
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!m) return undefined
  const fraction = m[3] ?? ''
  if (fraction.length > scale) return undefined
  const minor = Number(`${m[2]}${fraction.padEnd(scale, '0')}`)
  if (!Number.isSafeInteger(minor)) return undefined
  return m[1] === '-' ? -minor : minor
}

/** Küçük birimi noktalı ondalık metne çevirir (ölçek 2: 125050 → "1250.50"). */
export function formatDecimal(minor: number, scale: number): string {
  const sign = minor < 0 ? '-' : ''
  const digits = String(Math.abs(minor)).padStart(scale + 1, '0')
  return scale === 0 ? `${sign}${digits}` : `${sign}${digits.slice(0, -scale)}.${digits.slice(-scale)}`
}

function toBoolean(value: unknown): boolean | undefined {
  if (value === true || value === 1 || value === '1' || value === 'true' || value === 'on') return true
  if (value === false || value === 0 || value === '0' || value === 'false' || value === 'off') return false
  return undefined
}

/**
 * Değeri alan tanımına göre doğrular ve tipli satırlara çevirir. Hata metni döner; boş değer
 * ve zorunluluk çağıranda denetlenir.
 */
export function normalizeCustomValue(def: CustomFieldDefinition, raw: unknown): Stored | string {
  switch (def.type) {
    case 'text':
    case 'longtext': {
      if (typeof raw !== 'string' && typeof raw !== 'number') return __('metin olmalı')
      const text = def.type === 'text' ? String(raw).trim() : String(raw).replace(/\r\n/g, '\n').trim()
      if (def.type === 'text' && text.includes('\n')) return __('tek satır olmalı')
      const max = def.maxLength ?? DEFAULT_MAX_LENGTH[def.type]!
      if (text.length > max) return __('en çok {max} karakter olmalı', { max })
      return [{ text, int: null, date: null }]
    }
    case 'integer': {
      const n = typeof raw === 'string' ? Number(raw.trim()) : raw
      if (typeof n !== 'number' || !Number.isSafeInteger(n)) return __('tam sayı olmalı')
      if (def.min !== null && n < def.min) return __('en az {min} olmalı', { min: def.min })
      if (def.max !== null && n > def.max) return __('en çok {max} olmalı', { max: def.max })
      return [{ text: null, int: n, date: null }]
    }
    case 'decimal': {
      const scale = def.scale ?? DEFAULT_SCALE
      const minor = parseDecimal(raw, scale)
      if (minor === undefined) return __('en çok {scale} ondalık basamaklı sayı olmalı', { scale })
      if (def.min !== null && minor < def.min) return __('en az {scale} olmalı', { scale: formatDecimal(def.min, scale) })
      if (def.max !== null && minor > def.max) return __('en çok {scale} olmalı', { scale: formatDecimal(def.max, scale) })
      return [{ text: null, int: minor, date: null }]
    }
    case 'date': {
      if (typeof raw !== 'string' || !validDate(raw.trim())) return __('YYYY-AA-GG biçiminde geçerli bir tarih olmalı')
      return [{ text: null, int: null, date: raw.trim() }]
    }
    case 'boolean': {
      const b = toBoolean(raw)
      if (b === undefined) return __('evet veya hayır olmalı')
      return [{ text: null, int: b ? 1 : 0, date: null }]
    }
    case 'select': {
      const v = typeof raw === 'string' ? raw.trim() : raw
      if (typeof v !== 'string' || !def.options.some((o) => o.value === v)) return __('listedeki seçeneklerden biri olmalı')
      return [{ text: v, int: null, date: null }]
    }
    case 'multiselect': {
      const list = (Array.isArray(raw) ? raw : [raw]).filter((v) => !isEmpty(v))
      const values: string[] = []
      for (const v of list) {
        if (typeof v !== 'string' || !def.options.some((o) => o.value === v)) return __('listedeki seçeneklerden olmalı')
        if (!values.includes(v)) values.push(v)
      }
      // Seçenek sırasıyla saklanır; okumada aynı sırada döner.
      values.sort((a, b) => def.options.findIndex((o) => o.value === a) - def.options.findIndex((o) => o.value === b))
      return values.map((text) => ({ text, int: null, date: null }))
    }
    case 'link': {
      if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(raw.trim()))
        return __('geçerli bir kayıt kimliği olmalı')
      return [{ text: raw.trim(), int: null, date: null }]
    }
  }
}

function readValue(def: CustomFieldDefinition, rows: readonly ValueRow[]): CustomFieldValue | undefined {
  const first = rows[0]
  if (!first) return undefined
  switch (def.type) {
    case 'integer':
      return first.value_int ?? undefined
    case 'decimal':
      return first.value_int === null ? undefined : formatDecimal(first.value_int, def.scale ?? DEFAULT_SCALE)
    case 'boolean':
      return first.value_int === null ? undefined : first.value_int === 1
    case 'date':
      return first.value_date ?? undefined
    case 'multiselect':
      return [...rows].sort((a, b) => a.seq - b.seq).map((r) => r.value_text ?? '')
    default:
      return first.value_text ?? undefined
  }
}

export interface CustomFieldServiceOptions {
  tx: TransactionManager
  context: ExecutionContext
  ids: IdGenerator
}

/**
 * Özel alan servisi (ADR-0010). Hedef kayıt türlerini modüller bildirir (bellekte); alan
 * tanımları ve değerleri şirket kapsamlı tablolardadır. Kaynağı okuma ve yazma yetkisi
 * çağıran modülün handler'ında denetlenir.
 */
export class CustomFieldService {
  readonly #o: CustomFieldServiceOptions
  readonly #targets = new Map<string, CustomFieldTarget & { owner: string }>()

  constructor(options: CustomFieldServiceOptions) {
    this.#o = options
  }

  // --- Hedefler ---------------------------------------------------------------------------

  declareTarget(owner: string, target: CustomFieldTarget): void {
    if (!RESOURCE.test(target.type) || !target.type.startsWith(`${owner}.`)) {
      throw new ValidationError(
        __('Özel alan hedefi modül önekiyle "<modül>.<kayıt>" biçiminde olmalı: "{type}" ({owner})', { type: target.type, owner })
      )
    }
    if (!target.label.trim()) throw new ValidationError(__('Özel alan hedefi "{type}" için etiket gerekli.', { type: target.type }))
    if (this.#targets.has(target.type))
      throw new ValidationError(__('Özel alan hedefi "{type}" zaten bildirilmiş.', { type: target.type }))
    this.#targets.set(target.type, { owner, type: target.type, label: target.label })
  }

  removeOwner(owner: string): void {
    for (const [type, t] of this.#targets) if (t.owner === owner) this.#targets.delete(type)
  }

  targets(): CustomFieldTarget[] {
    return [...this.#targets.values()]
      .map(({ type, label }) => ({ type, label: __(label) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'tr'))
  }

  // --- Tanımlar (yönetim) -----------------------------------------------------------------

  async list(
    companyId: string,
    resourceType?: string,
    options: { activeOnly?: boolean } = {}
  ): Promise<CustomFieldDefinition[]> {
    const where = ['company_id = ?']
    const params: unknown[] = [companyId]
    if (resourceType) {
      where.push('resource_type = ?')
      params.push(resourceType)
    }
    if (options.activeOnly) where.push('is_active = 1')
    const rows = await this.#o.tx
      .connectionForRead()
      .all<DefinitionRow>(
        `SELECT * FROM core_custom_fields WHERE ${where.join(' AND ')} ORDER BY resource_type, sequence, label`,
        params as never
      )
    return rows.map(toDefinition)
  }

  async get(companyId: string, id: string): Promise<CustomFieldDefinition> {
    const row = await this.#o.tx
      .connectionForRead()
      .get<DefinitionRow>('SELECT * FROM core_custom_fields WHERE id = ? AND company_id = ?', [id, companyId])
    if (!row) throw new NotFoundError(__('Özel alan bulunamadı.'))
    return toDefinition(row)
  }

  async usage(companyId: string, id: string): Promise<number> {
    const row = await this.#o.tx
      .connectionForRead()
      .get<{ n: number }>(
        'SELECT COUNT(DISTINCT resource_id) AS n FROM core_custom_values WHERE company_id = ? AND field_id = ?',
        [companyId, id]
      )
    return row?.n ?? 0
  }

  async save(companyId: string, input: CustomFieldDefinitionInput): Promise<CustomFieldDefinition> {
    const issues: ValidationIssue[] = []
    const fail = (path: string, message: string) => issues.push({ path, message })
    const resourceType = input.resourceType
    if (!this.#targets.has(resourceType)) fail('resourceType', __('özel alan eklenebilen bir kayıt türü seçin'))
    const code = (input.code ?? '').trim()
    if (!CODE.test(code)) fail('code', __('küçük harfle başlayan, en çok 40 karakter (a-z, 0-9, _) olmalı'))
    const label = (input.label ?? '').trim()
    if (!label || label.length > 80) fail('label', __('zorunlu, en çok 80 karakter'))
    const type = input.type
    if (!CUSTOM_FIELD_TYPES.includes(type)) fail('type', __('geçerli bir alan türü seçin'))

    const options = this.#options(type, input.options ?? [], fail)
    let maxLength: number | null = null
    if (type === 'text' || type === 'longtext') {
      maxLength = input.maxLength ?? DEFAULT_MAX_LENGTH[type]!
      const limit = LENGTH_LIMIT[type]!
      if (!Number.isSafeInteger(maxLength) || maxLength < 1 || maxLength > limit)
        fail('maxLength', __('1 ile {limit} arasında olmalı', { limit }))
    }
    let scale: number | null = null
    if (type === 'decimal') {
      scale = input.scale ?? DEFAULT_SCALE
      if (!Number.isSafeInteger(scale) || scale < 0 || scale > 6) fail('scale', __('0 ile 6 arasında olmalı'))
    }
    let min: number | null = null
    let max: number | null = null
    if (type === 'integer' || type === 'decimal') {
      min = input.min ?? null
      max = input.max ?? null
      if (min !== null && !Number.isSafeInteger(min)) fail('min', __('geçerli bir sayı olmalı'))
      if (max !== null && !Number.isSafeInteger(max)) fail('max', __('geçerli bir sayı olmalı'))
      if (min !== null && max !== null && min > max) fail('max', __('en az değerden küçük olamaz'))
    }
    let linkType: string | null = null
    if (type === 'link') {
      linkType = (input.linkType ?? '').trim()
      if (!RESOURCE.test(linkType)) fail('linkType', __('hedef kayıt türünü "<modül>.<kayıt>" biçiminde girin'))
    }
    const help = input.help?.trim() || null
    if (help && help.length > 200) fail('help', __('en çok 200 karakter'))
    const sequence = input.sequence ?? 0
    if (!Number.isSafeInteger(sequence) || sequence < 0 || sequence > 9999)
      fail('sequence', __('0 ile 9999 arasında olmalı'))
    if (type === 'boolean' && input.required)
      fail('required', __('evet/hayır alanı zorunlu olamaz; boş değer "hayır" sayılır'))
    if (input.filterable && type === 'longtext') fail('filterable', __('uzun metin alanı filtrelenemez'))

    return this.#o.tx.transaction(async (uow) => {
      const now = this.#o.context.now().toISOString()
      const existing = input.id
        ? await uow.connection.get<DefinitionRow>('SELECT * FROM core_custom_fields WHERE id = ? AND company_id = ?', [
            input.id,
            companyId,
          ])
        : undefined
      if (input.id && !existing) throw new NotFoundError(__('Özel alan bulunamadı.'))
      if (existing) {
        if (existing.code !== code) fail('code', __('alan kodu sonradan değiştirilemez'))
        if (existing.resource_type !== resourceType) fail('resourceType', __('kayıt türü sonradan değiştirilemez'))
        const used = await this.usage(companyId, existing.id)
        if (used > 0 && existing.type !== type) fail('type', __('{used} kayıtta değeri olan alanın türü değiştirilemez', { used }))
        if (used > 0 && (type === 'select' || type === 'multiselect')) {
          const kept = new Set(options.map((o) => o.value))
          const inUse = await uow.connection.all<{ value_text: string }>(
            'SELECT DISTINCT value_text FROM core_custom_values WHERE company_id = ? AND field_id = ?',
            [companyId, existing.id]
          )
          const removed = inUse.map((r) => r.value_text).filter((v) => !kept.has(v))
          if (removed.length) fail('options', __('kullanımda olan seçenekler kaldırılamaz: {removed}', { removed: removed.join(', ') }))
        }
      } else if (code && CODE.test(code)) {
        const clash = await uow.connection.get<{ id: string }>(
          'SELECT id FROM core_custom_fields WHERE company_id = ? AND resource_type = ? AND code = ?',
          [companyId, resourceType, code]
        )
        if (clash) fail('code', __('bu kayıt türünde aynı kodlu alan var'))
      }
      if (issues.length) throw new ValidationError(__('Özel alan tanımı geçersiz.'), issues)

      const values = [
        label,
        type,
        input.required ? 1 : 0,
        input.filterable ? 1 : 0,
        options.length ? JSON.stringify(options) : null,
        min,
        max,
        maxLength,
        scale,
        linkType,
        help,
        sequence,
        input.active === false ? 0 : 1,
      ]
      if (existing) {
        if (input.version !== undefined && input.version !== existing.version) {
          throw new ConflictError(__('Özel alan başka biri tarafından değiştirildi; sayfayı yenileyip tekrar deneyin.'))
        }
        await uow.connection.run(
          `UPDATE core_custom_fields SET label = ?, type = ?, required = ?, filterable = ?, options = ?, min_value = ?, max_value = ?,
             max_length = ?, scale = ?, link_type = ?, help = ?, sequence = ?, is_active = ?, version = version + 1, updated_at = ?
           WHERE id = ? AND company_id = ?`,
          [...values, now, existing.id, companyId] as never
        )
        return this.get(companyId, existing.id)
      }
      const id = this.#o.ids.next()
      await uow.connection.run(
        `INSERT INTO core_custom_fields (id, company_id, resource_type, code, label, type, required, filterable, options, min_value,
           max_value, max_length, scale, link_type, help, sequence, is_active, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [id, companyId, resourceType, code, ...values, now, now] as never
      )
      return this.get(companyId, id)
    })
  }

  #options(
    type: CustomFieldType,
    raw: readonly CustomFieldOption[],
    fail: (path: string, message: string) => void
  ): CustomFieldOption[] {
    if (type !== 'select' && type !== 'multiselect') return []
    const options = raw
      .map((o) => ({ value: String(o.value ?? '').trim(), label: String(o.label ?? '').trim() }))
      .filter((o) => o.value || o.label)
      .map((o) => ({ value: o.value || o.label, label: o.label || o.value }))
    if (options.length === 0) fail('options', __('en az bir seçenek girin'))
    if (options.length > MAX_OPTIONS) fail('options', __('en çok {MAX_OPTIONS} seçenek olabilir', { MAX_OPTIONS }))
    if (options.some((o) => o.value.length > 80 || o.label.length > 80))
      fail('options', __('seçenek en çok 80 karakter olmalı'))
    if (new Set(options.map((o) => o.value)).size !== options.length) fail('options', __('aynı seçenek iki kez girilmiş'))
    return options
  }

  // --- Değerler (handler erişimi) ---------------------------------------------------------

  access(): CustomFieldAccess {
    return {
      definitions: (resourceType) => this.list(this.#o.context.requireCompanyId(), resourceType, { activeOnly: true }),
      values: (resourceType, resourceId) => this.values(resourceType, resourceId),
      set: (resourceType, resourceId, input, options) => this.set(resourceType, resourceId, input, options),
      remove: (resourceType, resourceId) => this.remove(resourceType, resourceId),
      search: (resourceType, code, value) => this.search(resourceType, code, value),
    }
  }

  async values(resourceType: string, resourceId: string): Promise<CustomFieldValues> {
    const companyId = this.#o.context.requireCompanyId()
    const defs = await this.list(companyId, resourceType)
    const rows = await this.#o.tx
      .connectionForRead()
      .all<ValueRow>(
        'SELECT field_id, seq, value_text, value_int, value_date FROM core_custom_values WHERE company_id = ? AND resource_type = ? AND resource_id = ?',
        [companyId, resourceType, resourceId]
      )
    const out: Record<string, CustomFieldValue> = {}
    for (const def of defs) {
      const value = readValue(
        def,
        rows.filter((r) => r.field_id === def.id)
      )
      if (value !== undefined) out[def.code] = value
    }
    return out
  }

  async set(
    resourceType: string,
    resourceId: string,
    input: Readonly<Record<string, unknown>>,
    options: { readonly complete?: boolean } = {}
  ): Promise<CustomFieldValues> {
    const companyId = this.#o.context.requireCompanyId()
    if (!this.#targets.has(resourceType)) throw new ValidationError(__('"{resourceType}" özel alan hedefi değil.', { resourceType }))
    const defs = await this.list(companyId, resourceType, { activeOnly: true })
    const byCode = new Map(defs.map((d) => [d.code, d]))
    const issues: ValidationIssue[] = []
    const writes: Array<{ def: CustomFieldDefinition; stored: Stored }> = []
    for (const code of Object.keys(input)) {
      if (!byCode.has(code)) issues.push({ path: `custom.${code}`, message: __('tanımlı bir özel alan değil') })
    }
    for (const def of defs) {
      const present = Object.prototype.hasOwnProperty.call(input, def.code)
      if (!present && !options.complete) continue
      const raw = input[def.code]
      if (isEmpty(raw)) {
        if (def.required) issues.push({ path: `custom.${def.code}`, message: __('zorunlu') })
        else if (present) writes.push({ def, stored: [] })
        continue
      }
      const result = normalizeCustomValue(def, raw)
      if (typeof result === 'string') issues.push({ path: `custom.${def.code}`, message: result })
      else writes.push({ def, stored: result })
    }
    if (issues.length) throw new ValidationError(__('Özel alanlar geçersiz.'), issues)
    if (writes.length) {
      await this.#o.tx.transaction(async (uow) => {
        const now = this.#o.context.now().toISOString()
        for (const { def, stored } of writes) {
          await uow.connection.run(
            'DELETE FROM core_custom_values WHERE company_id = ? AND field_id = ? AND resource_id = ?',
            [companyId, def.id, resourceId]
          )
          for (const [seq, v] of stored.entries()) {
            await uow.connection.run(
              `INSERT INTO core_custom_values (company_id, resource_type, resource_id, field_id, seq, value_text, value_int, value_date, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [companyId, resourceType, resourceId, def.id, seq, v.text, v.int, v.date, now]
            )
          }
        }
      })
    }
    return this.values(resourceType, resourceId)
  }

  async remove(resourceType: string, resourceId: string): Promise<void> {
    const companyId = this.#o.context.requireCompanyId()
    await this.#o.tx.transaction((uow) =>
      uow.connection.run(
        'DELETE FROM core_custom_values WHERE company_id = ? AND resource_type = ? AND resource_id = ?',
        [companyId, resourceType, resourceId]
      )
    )
  }

  async search(resourceType: string, code: string, value: unknown): Promise<string[]> {
    const companyId = this.#o.context.requireCompanyId()
    const def = (await this.list(companyId, resourceType, { activeOnly: true })).find((d) => d.code === code)
    if (!def) throw new NotFoundError(__('"{code}" özel alanı bulunamadı.', { code }))
    if (!def.filterable) throw new ValidationError(__('"{label}" alanı filtrelenebilir değil.', { label: def.label }))
    const result = normalizeCustomValue(def, value)
    if (typeof result === 'string') throw new ValidationError(__('"{label}" araması geçersiz: {result}', { label: def.label, result }))
    const target = result[0]
    if (!target) return []
    const column = target.date !== null ? 'value_date' : target.int !== null ? 'value_int' : 'value_text'
    const rows = await this.#o.tx
      .connectionForRead()
      .all<{ resource_id: string }>(
        `SELECT DISTINCT resource_id FROM core_custom_values WHERE company_id = ? AND field_id = ? AND ${column} = ? ORDER BY resource_id`,
        [companyId, def.id, target.date ?? target.int ?? target.text]
      )
    return rows.map((r) => r.resource_id)
  }
}
