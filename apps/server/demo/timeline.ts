/**
 * Demo şirketinin zaman çizelgesi. Senaryolar geçmişten bugüne kendi hızlarında yazılır; `at` ile beklerken sıra en eski
 * tarihteki senaryoya geçer. Böylece belge numaraları, stok hareketleri ve muhasebe fişleri bütün modüllerde tarih
 * sırasındadır. Aynı anda tek senaryo çalışır.
 */
import type { Clock } from '@atlas/kernel'
import { localDate } from '@atlas/sdk'

const DAY_MS = 86_400_000

/** Verilen ana kurulan ve oradan gerçek hızda akan saat; geriye gitmez, `limit` anını geçmez. */
export class DemoClock implements Clock {
  readonly #limit: number
  readonly #openedAt = Date.now()
  #base: number
  #setAt = Date.now()

  constructor(start: Date, limit: Date) {
    this.#base = start.getTime()
    this.#limit = limit.getTime()
  }

  now(): Date {
    const real = Date.now()
    return new Date(Math.min(this.#base + real - this.#setAt, this.#limit + real - this.#openedAt))
  }

  moveTo(target: number): void {
    this.#base = Math.max(this.now().getTime(), target)
    this.#setAt = Date.now()
  }
}

interface Waiting {
  readonly time: number
  readonly order: number
  readonly resume: () => void
}

export class Timeline {
  readonly clock: DemoClock
  /** Demonun "bugün"ü (YYYY-AA-GG, Türkiye saati) */
  readonly today: string
  readonly #waiting: Waiting[] = []
  #order = 0
  #yielded: () => void = () => {}

  constructor(now: Date, startDay: number) {
    this.today = localDate(now)
    this.clock = new DemoClock(new Date(this.#time(startDay, '08:00')), now)
  }

  /** Bugüne göre gün: `day(-30)` otuz gün öncesi. */
  day(offset = 0): string {
    return new Date(Date.parse(this.today) + offset * DAY_MS).toISOString().slice(0, 10)
  }

  /** Tarihin bugüne uzaklığı; geçmişte eksi. */
  offset(date: string): number {
    return Math.round((Date.parse(date) - Date.parse(this.today)) / DAY_MS)
  }

  /** `from` gününden dünün akşamına kadar biten aylar; `start` ve `end` ayın ilk ve son gününün uzaklığıdır. */
  finishedMonths(from: number): ReadonlyArray<{ readonly month: string; readonly start: number; readonly end: number }> {
    const months: Array<{ month: string; start: number; end: number }> = []
    for (let end = from; end < 0; end++) {
      const month = this.day(end).slice(0, 7)
      if (month !== this.day(end + 1).slice(0, 7)) months.push({ month, start: this.offset(`${month}-01`), end })
    }
    return months
  }

  /** Çizelgenin bulunduğu günün bugüne uzaklığı */
  get nowOffset(): number {
    return this.offset(localDate(this.clock.now()))
  }

  /** Saati verilen güne getirir; o güne kadar işi olan başka senaryolar önce çalışır. */
  at(offset: number, time = '10:00'): Promise<void> {
    return new Promise((resume) => {
      this.#waiting.push({ time: this.#time(offset, time), order: this.#order++, resume })
      this.#yielded()
    })
  }

  /** Senaryoları birlikte yürütür. Hata veren senaryo durur, diğerleri sürer. */
  async run(scenarios: ReadonlyArray<{ readonly name: string; readonly play: () => Promise<void> }>): Promise<Array<{ name: string; error: unknown }>> {
    const failures: Array<{ name: string; error: unknown }> = []
    for (const { name, play } of scenarios) {
      await this.#untilYield(() => {
        play()
          .catch((error: unknown) => failures.push({ name, error }))
          .finally(() => this.#yielded())
      })
    }
    while (this.#waiting.length) {
      this.#waiting.sort((a, b) => a.time - b.time || a.order - b.order)
      const next = this.#waiting.shift()!
      this.clock.moveTo(next.time)
      await this.#untilYield(next.resume)
    }
    return failures
  }

  #untilYield(start: () => void): Promise<void> {
    return new Promise((resolve) => {
      this.#yielded = resolve
      start()
    })
  }

  /** Türkiye yıl boyu UTC+3'tür. */
  #time(offset: number, time: string): number {
    return Date.parse(`${this.day(offset)}T${time}:00+03:00`)
  }
}
