import { randomBytes } from 'node:crypto'
import type { Clock, IdGenerator } from '@atlas/kernel'
import { SystemClock } from './clock.ts'

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

function encodeTime(time: number): string {
  let out = ''
  for (let i = 0; i < 10; i++) {
    out = ENCODING[time % 32] + out
    time = Math.floor(time / 32)
  }
  return out
}

/**
 * Monoton ULID üretici: aynı milisaniye içinde üretilen kimlikler de
 * sözlük sırasında artar (PDF 3.4: "ID: ULID, sıralı, uygulama üretir").
 */
export class UlidGenerator implements IdGenerator {
  readonly #clock: Clock
  #lastTime = -1
  #lastRandom: number[] = []

  constructor(clock: Clock = new SystemClock()) {
    this.#clock = clock
  }

  next(): string {
    const time = this.#clock.now().getTime()
    if (time === this.#lastTime) {
      this.#increment()
    } else {
      this.#lastTime = time
      this.#lastRandom = Array.from(randomBytes(16), (b) => b % 32)
    }
    return encodeTime(time) + this.#lastRandom.map((v) => ENCODING[v]).join('')
  }

  #increment(): void {
    for (let i = this.#lastRandom.length - 1; i >= 0; i--) {
      const value = this.#lastRandom[i]!
      if (value < 31) {
        this.#lastRandom[i] = value + 1
        return
      }
      this.#lastRandom[i] = 0
    }
    throw new Error('ULID rastgele bileşeni taştı (aynı ms içinde 2^80 kimlik).')
  }
}
