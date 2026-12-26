/**
 * YALNIZCA GELİŞTİRME: planı ayrı iş parçacığında kurar (ADR-0063). Bütün modüllerin sözleşmelerini ayrıştırmak işlemciyi
 * tutar; ana iş parçacığında yapılırsa sunucu o sürede hiçbir isteği yanıtlamaz.
 */
import { Worker } from 'node:worker_threads'
import { PlanError } from '@atlas/cli'
import type { Planned, PlanRequest, Preview } from './builder_plan.ts'

export interface PlannerRequest {
  readonly id: number
  readonly action: 'preview' | 'plan'
  readonly request: PlanRequest
}

export interface PlannerReply {
  readonly id: number
  readonly result?: Preview | Planned
  /** `input`: kullanıcının tanımda düzelteceği hata */
  readonly error?: { readonly message: string; readonly input: boolean; readonly stack?: string }
}

interface Waiter {
  resolve(result: Preview | Planned): void
  reject(error: Error): void
}

class Planner {
  #worker: Worker | undefined
  readonly #waiting = new Map<number, Waiter>()
  #nextId = 1

  /** İş parçacığını açar; açıksa bir şey yapmaz. */
  warm(): void {
    this.#open()
  }

  preview(request: PlanRequest): Promise<Preview> {
    return this.#ask('preview', request) as Promise<Preview>
  }

  plan(request: PlanRequest): Promise<Planned> {
    return this.#ask('plan', request) as Promise<Planned>
  }

  #ask(action: PlannerRequest['action'], request: PlanRequest): Promise<Preview | Planned> {
    const worker = this.#open()
    const id = this.#nextId++
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject })
      worker.ref()
      worker.postMessage({ id, action, request } satisfies PlannerRequest)
    })
  }

  #open(): Worker {
    if (this.#worker) return this.#worker
    // Ana sürecin yükleyicileri (hot-hook) iş parçacığına taşınmaz.
    const worker = new Worker(new URL('./builder_plan_worker.ts', import.meta.url), { execArgv: [] })
    worker.on('message', (reply: PlannerReply) => this.#settle(worker, reply))
    worker.on('error', (error: Error) => this.#fail(worker, error))
    worker.on('exit', () => this.#fail(worker, new Error('plan iş parçacığı kapandı')))
    // Boştaki iş parçacığı sürecin kapanmasını engellemez.
    worker.unref()
    this.#worker = worker
    return worker
  }

  #settle(worker: Worker, { id, result, error }: PlannerReply): void {
    const waiter = this.#waiting.get(id)
    if (!waiter) return
    this.#waiting.delete(id)
    if (this.#waiting.size === 0) worker.unref()
    if (result) waiter.resolve(result)
    else if (error?.input) waiter.reject(new PlanError(error.message))
    else waiter.reject(Object.assign(new Error(error?.message ?? 'plan kurulamadı'), error?.stack ? { stack: error.stack } : {}))
  }

  /** Bekleyen istekler hata alır; sonraki istek yeni iş parçacığı açar. */
  #fail(worker: Worker, error: Error): void {
    if (this.#worker !== worker) return
    this.#worker = undefined
    for (const { reject } of this.#waiting.values()) reject(error)
    this.#waiting.clear()
  }
}

export const planner = new Planner()
