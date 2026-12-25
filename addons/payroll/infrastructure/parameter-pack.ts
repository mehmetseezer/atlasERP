/** Hazır parametre paketi dosyadan okunur; değerler koda yazılmaz (iş kuralı 1). */
import { readFileSync } from 'node:fs'
import type { ParameterPack } from '../application/parameter-pack.ts'

export const parameterPack = (): ParameterPack => JSON.parse(readFileSync(new URL('../resources/parameters/tr.json', import.meta.url), 'utf8')) as ParameterPack
