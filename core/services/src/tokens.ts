import { Token } from '@atlas/core-kernel'
import type { SequenceService } from './sequences.ts'

export const ServicesTokens = {
  Sequences: new Token<SequenceService>('services.sequences'),
} as const
