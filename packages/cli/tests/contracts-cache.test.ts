import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeFiles, type PlannedFile } from '../src/index.ts'
import { readContracts } from '../src/contracts.ts'

describe('sözleşme önbelleği ve plan yazımı', () => {
  let dir = ''
  const write = (path: string, text: string) => writeFileSync(join(dir, path), text)
  const query = (name: string) => `export const ${name} = defineQuery<{ id: string }, string>('x.${name.toLowerCase()}.v1')\n`
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-contracts-'))
    mkdirSync(join(dir, 'contracts'))
    write('contracts/index.ts', "export * from './a.ts'\nexport * from './b.ts'\n")
    write('contracts/a.ts', query('First'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const names = () => readContracts(dir).queries.map((q) => q.const)

  it('değişmeyen modül yeniden ayrıştırılmaz; değişen ve sonradan eklenen dosya okunur', () => {
    expect(readContracts(dir)).toBe(readContracts(dir))
    expect(names()).toEqual(['First'])
    write('contracts/a.ts', query('Second'))
    expect(names()).toEqual(['Second'])
    write('contracts/b.ts', query('Third'))
    expect(names()).toEqual(['Second', 'Third'])
  })

  it('plan kurulduktan sonra değişen dosya varsa hiçbiri yazılmaz', () => {
    const file = (action: PlannedFile['action'], path: string, before: string, after: string) => ({ action, path, before, after, conflicts: [] })
    write('eski.ts', 'elle değişti')
    expect(() => writeFiles(dir, [file('create', 'yeni.ts', '', 'x'), file('edit', 'eski.ts', 'önceki', 'y')])).toThrow('yeniden önizleyin')
    expect(existsSync(join(dir, 'yeni.ts'))).toBe(false)
  })
})
