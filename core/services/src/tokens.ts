import { Token } from '@atlas/core-kernel'
import type { SequenceService } from './sequences.ts'
import type { FileService } from './storage.ts'
import type { ActivityService } from './activity.ts'

export const ServicesTokens = {
  Sequences: new Token<SequenceService>('services.sequences'),
  Files: new Token<FileService>('services.files'),
  Activity: new Token<ActivityService>('services.activity'),
} as const
