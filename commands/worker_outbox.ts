import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { outboxRunner } from '../app/core/events/outbox/outbox_runner.ts'

export default class WorkerOutbox extends BaseCommand {
  static commandName = 'worker:outbox'
  static description = 'Process pending transactional outbox domain events'

  static options: CommandOptions = {
    startApp: true,
    staysAlive: false,
  }

  @flags.boolean({
    description: 'Run a single poll batch and exit immediately',
    default: true,
  })
  declare once: boolean

  @flags.number({
    description: 'Batch size per poll cycle',
    default: 50,
  })
  declare batchSize: number

  @flags.number({
    description: 'Poll interval in milliseconds (when --no-once)',
    default: 3000,
  })
  declare interval: number

  async run() {
    if (this.once) {
      const result = await outboxRunner.tick(this.batchSize)
      this.logger.info(
        `Outbox tick complete: processed=${result.processed}, failed=${result.failed}, skipped=${result.skipped}`
      )
      return
    }

    this.logger.info(
      `Starting continuous outbox worker (interval=${this.interval}ms, batchSize=${this.batchSize})...`
    )
    outboxRunner.start({ intervalMs: this.interval, batchSize: this.batchSize })

    await new Promise<void>((resolve) => {
      const stop = () => {
        outboxRunner.stop()
        resolve()
      }
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
    })
  }
}
