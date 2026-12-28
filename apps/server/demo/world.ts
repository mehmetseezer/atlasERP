/** Senaryoların uygulamaya eriştiği yüz: komutlar gerçek komut veri yolundan, rolü olan kullanıcının adıyla geçer. */
import { ListPostingEvents } from '@atlas/addon-accounting/contracts'
import { ListShifts } from '@atlas/addon-pos/contracts'
import { SYSTEM_PRINCIPAL, userPrincipal } from '@atlas/kernel'
import type { CommandDefinition, QueryDefinition } from '@atlas/sdk'
import { MessagingTokens } from '@atlas/core-messaging'
import { ServicesTokens } from '@atlas/core-services'
import type { Application } from '../start/kernel.ts'
import type { Timeline } from './timeline.ts'

export interface Doc {
  readonly id: string
  readonly version: number
}

export class World {
  readonly time: Timeline
  readonly #app: Application
  companyId = ''
  /** Kullanıcı kısa adı → kimlik */
  readonly users: Record<string, string> = {}

  constructor(app: Application, time: Timeline) {
    this.#app = app
    this.time = time
  }

  at(offset: number, time?: string): Promise<void> {
    return this.time.at(offset, time)
  }
  day(offset = 0): string {
    return this.time.day(offset)
  }
  user(key: string): string {
    const id = this.users[key]
    if (!id) throw new Error(`demo kullanıcısı yok: ${key}`)
    return id
  }

  /** Komutu çalıştırır ve doğurduğu olayları teslim eder; sonraki adım zincirin sonucunu görür. */
  async run<I, O>(command: CommandDefinition<I, O>, input: NoInfer<I>, as?: string): Promise<O> {
    const result = await this.#as(as, command.name, () => this.#app.bus().dispatch(command, input))
    await this.deliver()
    return result
  }

  ask<I, O>(query: QueryDefinition<I, O>, input: NoInfer<I>, as?: string): Promise<O> {
    return this.#as(as, query.name, () => this.#app.bus().ask(query, input))
  }

  /** `{ id, version }` alan durum komutları (onayla, kesinleştir…). */
  act<I extends Doc, O>(command: CommandDefinition<I, O>, doc: Doc, more: Omit<NoInfer<I>, 'id' | 'version'>, as?: string): Promise<O>
  act<O>(command: CommandDefinition<Doc, O>, doc: Doc): Promise<O>
  act(command: CommandDefinition<Doc, unknown>, doc: Doc, more: object = {}, as?: string): Promise<unknown> {
    return this.run(command, { ...more, id: doc.id, version: doc.version }, as)
  }

  /** Durum komutunu kaydın güncel sürümüyle çalıştırır; belge arada başka modülden değişmiş olabilir. */
  async step<I extends Doc, O>(command: CommandDefinition<I, O>, get: QueryDefinition<{ readonly id: string }, Doc>, id: string, more: Omit<NoInfer<I>, 'id' | 'version'>, as?: string): Promise<O>
  async step<O>(command: CommandDefinition<Doc, O>, get: QueryDefinition<{ readonly id: string }, Doc>, id: string): Promise<O>
  async step(command: CommandDefinition<Doc, unknown>, get: QueryDefinition<{ readonly id: string }, Doc>, id: string, more: object = {}, as?: string): Promise<unknown> {
    return this.run(command, { ...more, id, version: (await this.ask(get, { id })).version }, as)
  }

  async deliver(): Promise<void> {
    for (let round = 0; round < 6; round++) {
      const { delivered } = await this.#app.dispatcher().drain()
      if (!delivered) return
    }
  }

  /** Arka plan işlerini (e-belge gönderimi, bildirim) çalıştırır; `schedule` zamanlanmış işi saatini beklemeden açar. */
  async work(schedule?: string): Promise<void> {
    if (schedule) await this.#app.container.resolve(ServicesTokens.Scheduler).runDue({ force: schedule })
    for (let round = 0; round < 3; round++) {
      const { claimed } = await this.#app.container.resolve(ServicesTokens.JobWorker).drain()
      await this.deliver()
      if (!claimed) return
    }
  }

  /** Yarım kalan arka plan işleri: işlenemeyen olaylar, fişe dönüşmeyen belgeler ve finansa geçmeyen vardiyalar. Sağlam demoda boştur. */
  async unfinished(): Promise<string[]> {
    const outbox = this.#app.container.resolve(MessagingTokens.Outbox)
    const events = [...(await outbox.list('dead')), ...(await outbox.list('pending'))].filter((e) => e.lastError)
    return [
      ...events.map((e) => `${e.name}: ${e.lastError}`),
      ...(await this.ask(ListPostingEvents, { status: 'failed' })).map((e) => `muhasebe fişi, ${e.source.no}: ${e.error}`),
      ...(await this.ask(ListShifts, {})).filter((s) => s.postError).map((s) => `vardiya ${s.number}: ${s.postError}`),
    ]
  }

  async #as<T>(key: string | undefined, name: string, call: () => Promise<T>): Promise<T> {
    const principal = key ? userPrincipal(this.user(key)) : SYSTEM_PRINCIPAL
    try {
      return await this.#app.context.run({ principal, ...(this.companyId ? { companyId: this.companyId } : {}) }, call)
    } catch (error) {
      throw new Error(`${name}${key ? ` (${key})` : ''}: ${(error as Error).message}${details(error)}`, { cause: error })
    }
  }
}

/** Doğrulama hatasının alan ayrıntısı; "Geçersiz girdi" tek başına neyin eksik olduğunu söylemez. */
function details(error: unknown): string {
  const issues = (error as { issues?: unknown; details?: unknown }).issues ?? (error as { details?: unknown }).details
  return issues ? ` ${JSON.stringify(issues)}` : ''
}
