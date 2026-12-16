/**
 * Sağlık kontrolü kayıt defteri (PDF 3.3, 5.6, 10.3 Operations). Kritik bir
 * kontrol başarısızsa genel durum 'failed' (503), kritik olmayan başarısızsa
 * 'degraded' olur. Ayrıntılar yalnızca operatör yüzeyinde gösterilir;
 * public /health yalnızca genel durumu döner.
 */
export type HealthStatus = 'ok' | 'degraded' | 'failed'

export interface HealthCheckResult {
  readonly status: HealthStatus
  readonly details?: Readonly<Record<string, unknown>>
}

export interface HealthCheck {
  readonly name: string
  /** Kritik kontrol başarısızsa uygulama 'failed' sayılır. */
  readonly critical?: boolean
  check(): HealthCheckResult | Promise<HealthCheckResult>
}

export interface HealthReport {
  readonly status: HealthStatus
  readonly checks: ReadonlyArray<{ name: string; status: HealthStatus; durationMs: number; details?: Readonly<Record<string, unknown>> }>
}

const RANK: Record<HealthStatus, number> = { ok: 0, degraded: 1, failed: 2 }

export class HealthRegistry {
  readonly #checks = new Map<string, HealthCheck>()
  readonly #now: () => number

  constructor(options: { now?: () => number } = {}) {
    this.#now = options.now ?? (() => performance.now())
  }

  register(check: HealthCheck): void {
    if (this.#checks.has(check.name)) throw new Error(`Sağlık kontrolü "${check.name}" zaten kayıtlı.`)
    this.#checks.set(check.name, check)
  }

  async run(): Promise<HealthReport> {
    const checks = await Promise.all(
      [...this.#checks.values()].map(async (c) => {
        const start = this.#now()
        let result: HealthCheckResult
        try {
          result = await c.check()
        } catch (error) {
          result = { status: 'failed', details: { error: error instanceof Error ? error.message : String(error) } }
        }
        // Kritik olmayan kontrolün başarısızlığı uygulamayı yalnızca 'degraded' yapar.
        const effective: HealthStatus = result.status === 'failed' && !c.critical ? 'degraded' : result.status
        return {
          name: c.name,
          status: effective,
          durationMs: Math.round((this.#now() - start) * 100) / 100,
          ...(result.details ? { details: result.details } : {}),
        }
      })
    )
    const status = checks.reduce<HealthStatus>((worst, c) => (RANK[c.status] > RANK[worst] ? c.status : worst), 'ok')
    return { status, checks }
  }
}
