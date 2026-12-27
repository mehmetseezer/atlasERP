import { InfrastructureError, __ } from '@atlas/kernel'
import type { Container } from './container.ts'
import type { Logger } from './logger.ts'

/** PDF 3.2 runtime profilleri. */
export type RuntimeProfile = 'http' | 'worker' | 'console'

export type KernelState = 'CREATED' | 'BOOTING' | 'READY' | 'FAILED' | 'STOPPING' | 'STOPPED'

export interface KernelPhaseContext {
  readonly profile: RuntimeProfile
  readonly container: Container
  readonly logger: Logger
}

/**
 * Başlangıç sırasının bir adımı (PDF 3.3: Config → Foundation → Veritabanı →
 * Discovery → Validation → Resolution → Registration → Boot → READY).
 * `stop` kapanışta ters sırayla çağrılır.
 */
export interface KernelPhase {
  readonly name: string
  /** Yalnızca bu profillerde çalışır; boşsa her profilde. */
  readonly profiles?: readonly RuntimeProfile[]
  start(ctx: KernelPhaseContext): void | Promise<void>
  stop?(ctx: KernelPhaseContext): void | Promise<void>
}

export class BootError extends InfrastructureError {
  override readonly code: string = 'BOOT_FAILED'
  readonly phase: string

  constructor(phase: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause)
    super(__('Başlangıç "{phase}" adımında başarısız oldu: {reason}', { phase, reason }), { cause, details: { phase } })
    this.phase = phase
  }
}

export interface KernelOptions {
  profile: RuntimeProfile
  container: Container
  logger: Logger
  /** Kapanışta her adım için üst süre (ms). */
  stopTimeoutMs?: number
}

/**
 * Jenerik lifecycle motoru. Somut adımları L5 (apps/server/start) bağlar;
 * Kernel üst katmanları bilmez. Adımlar deterministik sırayla çalışır; biri
 * başarısız olursa uygulama READY olmaz ve başlamış adımlar ters sırayla
 * kapatılır.
 */
export class Kernel {
  readonly profile: RuntimeProfile
  readonly container: Container
  readonly logger: Logger
  readonly #phases: KernelPhase[] = []
  readonly #started: KernelPhase[] = []
  readonly #stopTimeoutMs: number
  #state: KernelState = 'CREATED'
  #shutdownPromise: Promise<void> | undefined

  constructor(options: KernelOptions) {
    this.profile = options.profile
    this.container = options.container
    this.logger = options.logger.child({ component: 'kernel', profile: options.profile })
    this.#stopTimeoutMs = options.stopTimeoutMs ?? 10_000
  }

  get state(): KernelState {
    return this.#state
  }

  get phases(): readonly string[] {
    return this.#phases.map((p) => p.name)
  }

  use(phase: KernelPhase): this {
    if (this.#state !== 'CREATED') throw new InfrastructureError('Kernel başladıktan sonra adım eklenemez.')
    if (this.#phases.some((p) => p.name === phase.name)) {
      throw new InfrastructureError(`Kernel adımı "${phase.name}" iki kez eklendi.`)
    }
    this.#phases.push(phase)
    return this
  }

  async boot(): Promise<void> {
    if (this.#state !== 'CREATED') throw new InfrastructureError(`Kernel "${this.#state}" durumunda boot edilemez.`)
    this.#state = 'BOOTING'
    const ctx = this.#phaseContext()
    for (const phase of this.#phases) {
      if (phase.profiles && !phase.profiles.includes(this.profile)) continue
      const startedAt = performance.now()
      try {
        await phase.start(ctx)
        this.#started.push(phase)
        this.logger.debug('kernel adımı tamamlandı', {
          phase: phase.name,
          duration_ms: Math.round(performance.now() - startedAt),
        })
      } catch (error) {
        this.#state = 'FAILED'
        this.logger.error('kernel adımı başarısız', { phase: phase.name, error })
        await this.#stopStarted(ctx)
        throw new BootError(phase.name, error)
      }
    }
    this.#state = 'READY'
    this.logger.info('kernel READY', { phases: this.#started.map((p) => p.name) })
  }

  /** Kontrollü kapanış: başlamış adımlar ters sırayla durdurulur. İdempotenttir. */
  shutdown(reason = 'shutdown'): Promise<void> {
    this.#shutdownPromise ??= (async () => {
      if (this.#state === 'CREATED' || this.#state === 'STOPPED') {
        this.#state = 'STOPPED'
        return
      }
      this.#state = 'STOPPING'
      this.logger.info('kernel kapanıyor', { reason })
      await this.#stopStarted(this.#phaseContext())
      this.#state = 'STOPPED'
      this.logger.info('kernel STOPPED')
    })()
    return this.#shutdownPromise
  }

  /** SIGTERM/SIGINT ile kontrollü kapanış. Kaldırma fonksiyonu döner. */
  installSignalHandlers(target: NodeJS.Process = process): () => void {
    const handler = (signal: NodeJS.Signals) => {
      void this.shutdown(signal).then(
        () => target.exit(0),
        (error: unknown) => {
          this.logger.fatal('kapanış başarısız', { error })
          target.exit(1)
        }
      )
    }
    target.once('SIGTERM', handler)
    target.once('SIGINT', handler)
    return () => {
      target.off('SIGTERM', handler)
      target.off('SIGINT', handler)
    }
  }

  async #stopStarted(ctx: KernelPhaseContext): Promise<void> {
    while (this.#started.length > 0) {
      const phase = this.#started.pop()!
      if (!phase.stop) continue
      try {
        await withTimeout(Promise.resolve(phase.stop(ctx)), this.#stopTimeoutMs, phase.name)
      } catch (error) {
        this.logger.error('kernel adımı kapatılamadı', { phase: phase.name, error })
      }
    }
  }

  #phaseContext(): KernelPhaseContext {
    return { profile: this.profile, container: this.container, logger: this.logger }
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`"${label}" ${ms} ms içinde kapanmadı`)), ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}
