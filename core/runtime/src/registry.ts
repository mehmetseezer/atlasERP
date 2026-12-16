import { InfrastructureError } from '@atlas/kernel'
import type { Container } from '@atlas/core-kernel'
import type { ModuleDefinition, ModuleManifest } from '@atlas/sdk'

/** PDF 5.3 runtime durum makinesi (her başlangıçta hesaplanır). */
export type ModuleRuntimeState =
  | 'DISCOVERED'
  | 'VALIDATED'
  | 'RESOLVED'
  | 'REGISTERED'
  | 'BOOTING'
  | 'READY'
  | 'STOPPING'
  | 'STOPPED'
  | 'FAILED'

const TRANSITIONS: Record<ModuleRuntimeState, readonly ModuleRuntimeState[]> = {
  DISCOVERED: ['VALIDATED', 'FAILED'],
  VALIDATED: ['RESOLVED', 'FAILED'],
  RESOLVED: ['REGISTERED', 'FAILED'],
  REGISTERED: ['BOOTING', 'FAILED', 'STOPPING'],
  BOOTING: ['READY', 'FAILED'],
  READY: ['STOPPING'],
  STOPPING: ['STOPPED'],
  STOPPED: [],
  FAILED: [],
}

export type FailurePhase = 'discovery' | 'validation' | 'resolution' | 'registration' | 'boot' | 'install'

export interface ModuleRecord {
  readonly id: string
  readonly dir: string
  state: ModuleRuntimeState
  manifest?: ModuleManifest
  definition?: ModuleDefinition
  scope?: Container
  failure?: { phase: FailurePhase; reason: string }
  /** Mevcut ve uyumlu optional bağımlılıklar. */
  optionalDependencies: readonly string[]
}

export interface ModuleStatus {
  readonly id: string
  readonly version: string | undefined
  readonly state: ModuleRuntimeState
  readonly failure?: { phase: FailurePhase; reason: string }
}

/** Registry: modül kayıtlarını ve durum geçişlerini tutar; geçersiz geçişi reddeder. */
export class ModuleRegistry {
  readonly #records = new Map<string, ModuleRecord>()

  add(record: Omit<ModuleRecord, 'state' | 'optionalDependencies'>): ModuleRecord {
    if (this.#records.has(record.id)) throw new InfrastructureError(`Modül "${record.id}" zaten kayıtlı.`)
    const full: ModuleRecord = { ...record, state: 'DISCOVERED', optionalDependencies: [] }
    this.#records.set(record.id, full)
    return full
  }

  get(id: string): ModuleRecord | undefined {
    return this.#records.get(id)
  }

  require(id: string): ModuleRecord {
    const record = this.#records.get(id)
    if (!record) throw new InfrastructureError(`Modül "${id}" bulunamadı.`)
    return record
  }

  all(): ModuleRecord[] {
    return [...this.#records.values()]
  }

  inState(...states: ModuleRuntimeState[]): ModuleRecord[] {
    return this.all().filter((r) => states.includes(r.state))
  }

  transition(id: string, to: ModuleRuntimeState): void {
    const record = this.require(id)
    if (!TRANSITIONS[record.state].includes(to)) {
      throw new InfrastructureError(`Geçersiz durum geçişi: ${id} ${record.state} → ${to}`)
    }
    record.state = to
  }

  fail(id: string, phase: FailurePhase, reason: string): void {
    const record = this.require(id)
    if (record.state === 'FAILED') return
    record.state = 'FAILED'
    record.failure = { phase, reason }
  }

  status(): ModuleStatus[] {
    return this.all()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((r) => ({
        id: r.id,
        version: r.manifest?.version,
        state: r.state,
        ...(r.failure ? { failure: r.failure } : {}),
      }))
  }
}
