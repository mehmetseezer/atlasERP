import type { Clock } from '@atlas/kernel'

export class SystemClock implements Clock {
  now(): Date {
    return new Date()
  }
}

/** Testler için elle ilerletilebilen saat. */
export class FixedClock implements Clock {
  #current: number

  constructor(start: Date | string = '2026-01-01T00:00:00.000Z') {
    this.#current = new Date(start).getTime()
  }

  now(): Date {
    return new Date(this.#current)
  }

  advance(ms: number): void {
    this.#current += ms
  }

  set(date: Date | string): void {
    this.#current = new Date(date).getTime()
  }
}
