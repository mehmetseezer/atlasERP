import type { ExecutionContext } from './execution-context.ts'

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal'

const LEVEL_ORDER: Record<LogLevel, number> = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 }

/** Her zaman maskelenen alan adları (büyük/küçük harf duyarsız). */
const DEFAULT_SECRET_KEYS = ['password', 'passwd', 'secret', 'token', 'apikey', 'api_key', 'authorization', 'cookie']

export type LogSink = (line: string) => void

export interface LoggerOptions {
  level?: LogLevel
  sink?: LogSink
  context?: ExecutionContext | undefined
  secretKeys?: Iterable<string>
  bindings?: Record<string, unknown>
}

/**
 * Yapılandırılmış JSON logger (PDF 3.4). Execution Context'ten
 * correlation_id, company_id ve actor_id otomatik eklenir; gizli alanlar
 * maskelenir.
 */
export class Logger {
  readonly #level: LogLevel
  readonly #sink: LogSink
  readonly #context: ExecutionContext | undefined
  readonly #secretKeys: Set<string>
  readonly #bindings: Record<string, unknown>

  constructor(options: LoggerOptions = {}) {
    this.#level = options.level ?? 'info'
    this.#sink = options.sink ?? ((line) => process.stdout.write(line + '\n'))
    this.#context = options.context
    this.#secretKeys = new Set([...DEFAULT_SECRET_KEYS, ...(options.secretKeys ?? [])].map((k) => k.toLowerCase()))
    this.#bindings = options.bindings ?? {}
  }

  child(bindings: Record<string, unknown>): Logger {
    return new Logger({
      level: this.#level,
      sink: this.#sink,
      context: this.#context,
      secretKeys: this.#secretKeys,
      bindings: { ...this.#bindings, ...bindings },
    })
  }

  isLevelEnabled(level: LogLevel): boolean {
    return LEVEL_ORDER[level] >= LEVEL_ORDER[this.#level]
  }

  trace(message: string, fields?: Record<string, unknown>): void {
    this.log('trace', message, fields)
  }
  debug(message: string, fields?: Record<string, unknown>): void {
    this.log('debug', message, fields)
  }
  info(message: string, fields?: Record<string, unknown>): void {
    this.log('info', message, fields)
  }
  warn(message: string, fields?: Record<string, unknown>): void {
    this.log('warn', message, fields)
  }
  error(message: string, fields?: Record<string, unknown>): void {
    this.log('error', message, fields)
  }
  fatal(message: string, fields?: Record<string, unknown>): void {
    this.log('fatal', message, fields)
  }

  log(level: LogLevel, message: string, fields: Record<string, unknown> = {}): void {
    if (!this.isLevelEnabled(level)) return
    const state = this.#context?.current()
    const entry: Record<string, unknown> = {
      time: (state?.clock.now() ?? new Date()).toISOString(),
      level,
      msg: message,
      ...this.#bindings,
    }
    if (state) {
      entry.correlation_id = state.correlationId
      if (state.companyId) entry.company_id = state.companyId
      if (state.principal) entry.actor_id = state.principal.id
    }
    Object.assign(entry, fields)
    this.#sink(JSON.stringify(this.#mask(entry, new WeakSet())))
  }

  #mask(value: unknown, seen: WeakSet<object>): unknown {
    if (value instanceof Error) {
      return { name: value.name, message: value.message, stack: value.stack }
    }
    if (value === null || typeof value !== 'object') return value
    if (seen.has(value)) return '[Circular]'
    seen.add(value)
    if (Array.isArray(value)) return value.map((v) => this.#mask(v, seen))
    const out: Record<string, unknown> = {}
    for (const [key, v] of Object.entries(value)) {
      out[key] = this.#secretKeys.has(key.toLowerCase()) ? '***' : this.#mask(v, seen)
    }
    return out
  }
}
