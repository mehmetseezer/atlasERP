import { Token } from '@atlas/kernel'
import type { ModuleRuntime } from './module-runtime.ts'
import type { PresentationRegistry } from './presentation.ts'

export const RuntimeTokens = {
  Modules: new Token<ModuleRuntime>('runtime.modules'),
  Presentation: new Token<PresentationRegistry>('runtime.presentation'),
} as const
