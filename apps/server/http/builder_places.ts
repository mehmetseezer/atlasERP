/**
 * YALNIZCA GELİŞTİRME: Modül Oluşturucu'nun ortak yer bilgisi: addons kökleri, modül klasörü ve tanım dosyaları.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { readDefinition, type EntityDefinition } from '@atlas/cli'
import { REPO_ROOT } from '../start/kernel.ts'
import { atlasApplication } from './atlas_state.ts'

export const HOME = '/_dev/builder'
const MODULE_ID = /^[a-z][a-z0-9_]*$/
/** Platform modülü: oluşturucuyla değiştirilmez (plan: kapsam dışı). */
const PLATFORM = new Set(['base'])
/** Yazılan ama çalışan sürece henüz yüklenmemiş modüller; sunucu yeniden başlayınca boşalır. */
export const changed = new Set<string>()

export interface Location {
  readonly root: string
  readonly addons: string
}

export interface Manifest {
  readonly name: string
  readonly version: string
  readonly data: { readonly tablePrefix: string; readonly tables: ReadonlyArray<{ readonly name: string }> }
}

/** Yeni modül ilk addons köküne yazılır. */
export const locations = (): Location[] =>
  atlasApplication()
    .config.addonsPath.split(',')
    .map((p) => p.trim())
    .map((p) => (isAbsolute(p) ? p : resolve(REPO_ROOT, p)))
    .map((p) => ({ root: dirname(p), addons: basename(p) }))

export const locate = (id: string): Location | undefined =>
  MODULE_ID.test(id) && !PLATFORM.has(id)
    ? locations().find((l) => existsSync(join(l.root, l.addons, id, 'module.json')))
    : undefined

export const manifestOf = (l: Location, id: string) =>
  JSON.parse(readFileSync(join(l.root, l.addons, id, 'module.json'), 'utf8')) as Manifest

export function definitionsOf(l: Location, id: string): EntityDefinition[] {
  const dir = join(l.root, l.addons, id, 'builder')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
    .sort()
    .map((f) => readDefinition(readFileSync(join(dir, f), 'utf8')))
}

/** Değiştirilebilen modüller, kökleriyle; aynı kimlik iki kökte varsa ilki geçerlidir. */
export function places(): Array<{ readonly id: string; readonly at: Location }> {
  const seen = new Set<string>()
  return locations().flatMap((at) =>
    readdirSync(join(at.root, at.addons))
      .sort()
      .filter((id) => locate(id)?.root === at.root && !seen.has(id) && seen.add(id))
      .map((id) => ({ id, at }))
  )
}
