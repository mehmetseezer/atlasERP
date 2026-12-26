/** Modülün tanıtım turu (ADR-0062): resources/tours.json. Üretilen kod yoktur; dosyanın tamamı tur düzenleyicisinindir. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readTours, type ModuleTours } from '@atlas/sdk'
import { Plan, PlanError } from '../plan.ts'

export const TOURS_FILE = 'resources/tours.json'

export const toursJson = (tours: ModuleTours): string => `${JSON.stringify(tours, null, 2)}\n`

export function toursOf(moduleDir: string): ModuleTours {
  const path = join(moduleDir, TOURS_FILE)
  return existsSync(path) ? checked(() => readTours(JSON.parse(readFileSync(path, 'utf8')))) : { pages: {} }
}

export function makeToursFrom(o: { readonly root: string; readonly addons: string; readonly module: string; readonly tours: unknown }): Plan {
  const content = toursJson(checked(() => readTours(o.tours)))
  const path = join(o.root, o.addons, o.module, TOURS_FILE)
  const plan = new Plan(o.root)
  return existsSync(path) ? plan.edit(path, () => content) : plan.create(path, content)
}

function checked<T>(read: () => T): T {
  try {
    return read()
  } catch (error) {
    throw new PlanError((error as Error).message)
  }
}
