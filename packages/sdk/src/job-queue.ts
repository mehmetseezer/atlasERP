/**
 * Arka plan işi tanımı ve kuyruğa alma sözleşmesi (PDF: Queue; core_jobs). İş, kuyruğa
 * alındığı command'ın transaction'ıyla birlikte yazılır; commit edilmezse çalışmaz.
 */
export interface JobDefinition<P> {
  readonly kind: 'job'
  /** `<modül>.<ad>` biçiminde. */
  readonly name: string
  /** @internal yalnızca tip taşıyıcı */
  readonly __types?: { payload: P }
}

export function defineJob<P = void>(name: string): JobDefinition<P> {
  return Object.freeze({ kind: 'job' as const, name })
}

export interface EnqueueOptions {
  /** Bu kadar ms sonra çalıştır. */
  readonly delayMs?: number
  /** Bu zamanda çalıştır (delayMs ile birlikte verilmez). */
  readonly runAt?: Date
  /** Aynı iş + şirket + anahtar için bekleyen iş varsa yenisi eklenmez. */
  readonly uniqueKey?: string
}

export interface JobQueueAccess {
  /** İşi kuyruğa alır (yalnızca modülün kendi işleri). Yazma transaction'ına katılır. */
  enqueue<P>(job: JobDefinition<P>, payload: P, options?: EnqueueOptions): Promise<void>
}
