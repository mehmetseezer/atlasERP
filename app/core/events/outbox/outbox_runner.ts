import { coreOutboxWorker, type OutboxWorker } from './outbox_worker.ts'

export interface OutboxRunnerOptions {
  intervalMs?: number
  batchSize?: number
}

/**
 * Overlap-safe background runner for the Transactional Outbox Worker.
 * Can run in-process (web server) or standalone via `node ace worker:outbox`.
 */
export class OutboxRunner {
  private timer: NodeJS.Timeout | null = null
  private inFlight = false
  private running = false

  constructor(private readonly worker: OutboxWorker = coreOutboxWorker) {}

  isRunning(): boolean {
    return this.running
  }

  /**
   * Execute a single non-overlapping poll cycle.
   */
  async tick(batchSize: number = 50): Promise<{
    processed: number
    failed: number
    skipped: number
    busy?: boolean
  }> {
    if (this.inFlight) {
      return { processed: 0, failed: 0, skipped: 0, busy: true }
    }

    this.inFlight = true
    try {
      return await this.worker.processPendingEvents(batchSize)
    } finally {
      this.inFlight = false
    }
  }

  /**
   * Start polling pending outbox events on a fixed interval.
   */
  start(options: OutboxRunnerOptions = {}): void {
    if (this.running) return

    const intervalMs = Math.max(500, options.intervalMs ?? 5000)
    const batchSize = Math.max(1, options.batchSize ?? 50)
    this.running = true

    this.timer = setInterval(() => {
      this.tick(batchSize).catch((err) => {
        console.error('[atlas:outbox] Background poll failed:', err)
      })
    }, intervalMs)

    // Allow process to exit gracefully when no other work remains
    if (typeof this.timer.unref === 'function') {
      this.timer.unref()
    }
  }

  /**
   * Stop polling and clear the active timer.
   */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.running = false
  }
}

export const outboxRunner = new OutboxRunner(coreOutboxWorker)
