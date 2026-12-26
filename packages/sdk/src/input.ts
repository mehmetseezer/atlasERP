import { ValidationError } from '@atlas/kernel'
import { compareDecimals } from './report.ts'

export type InputIssue = { path: string; message: string }

/** Girdi okuyucu: hataları toplar, sonda tek ValidationError fırlatır. */
export class InputReader {
  readonly issues: InputIssue[] = []
  readonly #value: Record<string, unknown>

  constructor(input: unknown) {
    this.#value = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  }

  text(
    path: string,
    options: {
      required?: boolean
      max?: number
      pattern?: RegExp
      patternMessage?: string
    } = {}
  ): string | undefined {
    const raw = this.#value[path]
    if (raw === undefined || raw === null || raw === '') {
      if (options.required) this.issues.push({ path, message: 'zorunlu' })
      return raw === '' ? '' : undefined
    }
    if (typeof raw !== 'string') {
      this.issues.push({ path, message: 'metin olmalı' })
      return undefined
    }
    const value = raw.trim()
    if (options.required && value === '') this.issues.push({ path, message: 'zorunlu' })
    if (value.length > (options.max ?? 200))
      this.issues.push({
        path,
        message: `en çok ${options.max ?? 200} karakter olabilir`,
      })
    if (options.pattern && value !== '' && !options.pattern.test(value))
      this.issues.push({
        path,
        message: options.patternMessage ?? 'biçimi geçersiz',
      })
    return value
  }

  int(path: string, options: { required?: boolean; min?: number; max?: number } = {}): number | undefined {
    const raw = this.#value[path]
    if (raw === undefined || raw === null || raw === '') {
      if (options.required) this.issues.push({ path, message: 'zorunlu' })
      return undefined
    }
    const n = typeof raw === 'string' ? Number(raw) : raw
    if (typeof n !== 'number' || !Number.isInteger(n)) {
      this.issues.push({ path, message: 'tam sayı olmalı' })
      return undefined
    }
    if ((options.min !== undefined && n < options.min) || (options.max !== undefined && n > options.max)) {
      this.issues.push({
        path,
        message: `${options.min ?? '-∞'} ile ${options.max ?? '∞'} arasında olmalı`,
      })
    }
    return n
  }

  /** Ondalık metnin sınırları (dahil); biçimi bozuk değeri `text` zaten bildirmiştir. */
  range(path: string, value: string | undefined, { min, max }: { min?: string; max?: string }): void {
    if (!value || !/^-?\d+(\.\d{1,10})?$/.test(value)) return
    if ((min === undefined || compareDecimals(value, min) >= 0) && (max === undefined || compareDecimals(value, max) <= 0)) return
    const message = min === undefined ? `en çok ${max} olabilir` : max === undefined ? `en az ${min} olmalı` : `${min} ile ${max} arasında olmalı`
    this.issues.push({ path, message })
  }

  bool(path: string): boolean | undefined {
    const raw = this.#value[path]
    if (raw === undefined || raw === null || raw === '') return undefined
    if (typeof raw === 'boolean') return raw
    if (raw === 'true' || raw === '1' || raw === 'on') return true
    if (raw === 'false' || raw === '0') return false
    this.issues.push({ path, message: 'evet/hayır olmalı' })
    return undefined
  }

  list(path: string, options: { pattern?: RegExp; max?: number } = {}): string[] {
    const raw = this.#value[path]
    if (raw === undefined || raw === null) return []
    const items = Array.isArray(raw) ? raw : [raw]
    const out: string[] = []
    for (const [i, item] of items.entries()) {
      if (typeof item !== 'string' || (options.pattern && !options.pattern.test(item))) {
        this.issues.push({ path: `${path}[${i}]`, message: 'geçersiz değer' })
        continue
      }
      if (!out.includes(item)) out.push(item)
    }
    if (out.length > (options.max ?? 500)) this.issues.push({ path, message: 'çok fazla değer' })
    return out
  }

  /** Alan verilmiş mi (boş liste ile hiç verilmemiş listeyi ayırmak için) */
  has(path: string): boolean {
    return this.#value[path] !== undefined && this.#value[path] !== null
  }

  /** İç içe nesne için okuyucu; hataları `absorb` ile üst okuyucuya taşınır. */
  nested(path: string): InputReader {
    return new InputReader(this.#value[path])
  }

  absorb(path: string, child: InputReader): void {
    for (const issue of child.issues) this.issues.push({ ...issue, path: `${path}.${issue.path}` })
  }

  done(): void {
    if (this.issues.length > 0) throw new ValidationError('Geçersiz girdi', this.issues)
  }
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Biçimi denetlenen metin alanları (module builder: `text(email)`) */
export const TEXT_FORMATS = {
  email: { pattern: EMAIL, message: 'geçerli bir e-posta adresi (ad@ornek.com)' },
  phone: { pattern: /^\+?[0-9][0-9 ()/-]{5,24}$/, message: 'geçerli bir telefon numarası (+90 212 555 00 00)' },
  url: { pattern: /^https?:\/\/[^\s/?#]+\S*$/i, message: 'http:// ya da https:// ile başlayan bir adres' },
  time: { pattern: /^([01]\d|2[0-3]):[0-5]\d$/, message: 'SS:DD biçiminde saat' },
} as const
export type TextFormat = keyof typeof TEXT_FORMATS
export const ID = /^[0-9A-Za-z_-]{1,64}$/

/**
 * Başka modülün komutunu çağıranın diliyle çalıştırır: komutun alan hataları, değerin geldiği alanın adıyla
 * tek cümlede söylenir (`{ taxNumber: 'Vergi no' }` → "Vergi no: zorunlu"). Liste yolları `lines[].qty` yazılır.
 */
export async function withInputLabels<T>(labels: Readonly<Record<string, string>>, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof ValidationError) || !error.issues.length) throw error
    const texts = error.issues.map(({ path, message }) => {
      const key = path.replace(/\[\d+\]|\.\d+(?=\.|$)/g, '[]')
      return `${labels[key] ?? path}: ${message}`
    })
    throw new ValidationError(`${[...new Set(texts)].join('; ')}.`, [], { cause: error })
  }
}
