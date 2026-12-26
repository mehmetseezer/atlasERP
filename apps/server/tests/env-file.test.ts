import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ensureAppKey, explainMissingAppKey, type EnvFolders } from '../start/env_file.ts'

const KEY = 'gizli-anahtar-0123456789abcdef'
let repo: string
let at: EnvFolders
let env: string

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'atlas-env-'))
  at = { repo, server: join(repo, 'apps', 'server') }
  mkdirSync(at.server, { recursive: true })
  env = join(at.server, '.env')
  writeFileSync(join(at.server, '.env.example'), 'PORT=3333\nAPP_KEY=\nHOST=localhost\n')
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

const keyOf = () => parseEnv(readFileSync(env, 'utf8')).APP_KEY

describe('APP_KEY neden okunamıyor', () => {
  it('dosya yoksa oluşturacak komutu söyler', () => {
    expect(explainMissingAppKey(at)).toMatch(/bulunamadı.*npm run env:key/)
  })

  it.each([['.env'], ['.env.txt'], ['apps/server/.env.txt'], ['apps/server/env.txt']])('yanlış yerdeki %s dosyasını bulur', (name) => {
    const path = join(repo, name)
    writeFileSync(path, `APP_KEY=${KEY}\n`)
    expect(explainMissingAppKey(at)).toContain(path)
    expect(explainMissingAppKey(at)).toContain(env)
    expect(ensureAppKey(at).state).toBe('blocked')
  })

  it.each([
    ['altta kalan boş satır', `APP_KEY=${KEY}\nPORT=1\nAPP_KEY=\n`],
    ['yorum satırı', `# APP_KEY=${KEY}\n`],
    ['iki nokta', `APP_KEY: ${KEY}\n`],
    ['# ile başlayan değer', `APP_KEY=#${KEY}\n`],
  ])('yazılı ama okunmayan anahtarı ayırt eder: %s', (_, text) => {
    writeFileSync(env, text)
    expect(explainMissingAppKey(at)).toMatch(/yazılı ama boş okunuyor/)
    expect(explainMissingAppKey(at)).not.toContain(KEY)
    expect(ensureAppKey(at).state).toBe('blocked')
    expect(readFileSync(env, 'utf8')).toBe(text)
  })

  it('UTF-16 dosyayı tanır', () => {
    writeFileSync(env, Buffer.from(`\uFEFFAPP_KEY=${KEY}\r\n`, 'utf16le'))
    expect(explainMissingAppKey(at)).toMatch(/UTF-16/)
    expect(ensureAppKey(at).state).toBe('blocked')
  })
})

describe('APP_KEY üretimi', () => {
  it('dosyayı örnekten oluşturur, ikinci çalıştırmada anahtarı korur', () => {
    expect(ensureAppKey(at)).toEqual({ state: 'created', path: env })
    const key = keyOf()
    expect(Buffer.from(key!, 'base64url')).toHaveLength(32)
    expect(parseEnv(readFileSync(env, 'utf8'))).toMatchObject({ PORT: '3333', HOST: 'localhost' })
    expect(ensureAppKey(at).state).toBe('present')
    expect(keyOf()).toBe(key)
  })

  it.each([
    ['boş', 'PORT=1\r\nAPP_KEY=\r\nHOST=x\r\n'],
    ['boş tırnak', 'PORT=1\nAPP_KEY=""\nHOST=x\n'],
    ['eksik', 'PORT=1\nHOST=x'],
  ])('%s anahtarı doldurur, öteki satırları korur', (_, text) => {
    writeFileSync(env, text)
    expect(ensureAppKey(at).state).toBe('filled')
    expect(keyOf()).toHaveLength(43)
    expect(parseEnv(readFileSync(env, 'utf8'))).toMatchObject({ PORT: '1', HOST: 'x' })
  })
})
