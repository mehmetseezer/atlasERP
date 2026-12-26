/** Gözetmen: worker sunucu hazır olunca açılır, onunla yeniden başlar ve kapanır (ADR-0056). */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-supervise-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const supervise = JSON.stringify(new URL('../bin/supervise.ts', import.meta.url).href)

/** Sunucu ve worker yaptıklarını `log`a yazar. */
async function run(server: string, worker: string): Promise<{ code: number | null; log: string[] }> {
  const log = join(dir, 'log')
  writeFileSync(log, '')
  const head = `import { appendFileSync, readFileSync } from 'node:fs'
    const say = (m) => appendFileSync(${JSON.stringify(log)}, m + '\\n')
    const seen = (m) => readFileSync(${JSON.stringify(log)}, 'utf8').split(m).length - 1
    const until = (m, n, then) => { const t = setInterval(() => { if (seen(m) >= n) { clearInterval(t); then() } }, 20) }
    setTimeout(() => process.exit(99), 15000)\n`
  writeFileSync(join(dir, 'server.mjs'), head + server)
  writeFileSync(join(dir, 'worker.mjs'), head + worker)
  writeFileSync(
    join(dir, 'main.mjs'),
    `import { supervise } from ${supervise}
    supervise(${JSON.stringify(join(dir, 'server.mjs'))}, { companion: ${JSON.stringify(join(dir, 'worker.mjs'))} })`
  )
  const child = spawn(process.execPath, [join(dir, 'main.mjs')], { stdio: 'ignore' })
  const code = await new Promise<number | null>((resolve) => child.once('exit', resolve))
  return { code, log: readFileSync(log, 'utf8').trim().split('\n') }
}

const WORKER = `say('worker açıldı'); process.once('disconnect', () => { say('worker kapandı'); process.exit() }); setInterval(() => {}, 1000)`

describe('gözetmen', () => {
  it('sunucu yeniden başlarken worker da yeniden başlar; sunucu kapanınca worker kapanır', async () => {
    const { code, log } = await run(
      `const second = seen('sunucu') > 0
      say('sunucu açıldı')
      setTimeout(() => { say('hazır'); process.send('ready') }, 200)
      until('worker açıldı', second ? 2 : 1, () => process.exit(second ? 0 : 75))`,
      WORKER
    )
    expect(code).toBe(0)
    const once = ['sunucu açıldı', 'hazır', 'worker açıldı', 'worker kapandı']
    expect(log).toEqual([...once, ...once])
  }, 20_000)

  it('kendi başına düşen worker yeniden açılır, sunucu çalışmaya devam eder', async () => {
    const { code, log } = await run(`say('sunucu açıldı'); process.send('ready'); until('worker düştü', 2, () => process.exit(3))`, `say('worker düştü'); process.exit(1)`)
    expect(code).toBe(3)
    expect(log).toEqual(['sunucu açıldı', 'worker düştü', 'worker düştü'])
  }, 20_000)
})
