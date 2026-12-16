import { Token } from '@atlas/core-kernel'
import type { SequenceService } from './sequences.ts'
import type { FileService } from './storage.ts'
import type { ActivityService } from './activity.ts'
import type { JobQueue, JobWorker, Scheduler } from './jobs.ts'
import type { ExtensionRegistry } from './extensions.ts'
import type { ParameterStore } from './parameters.ts'

export const ServicesTokens = {
  Sequences: new Token<SequenceService>('services.sequences'),
  Files: new Token<FileService>('services.files'),
  Activity: new Token<ActivityService>('services.activity'),
  Jobs: new Token<JobQueue>('services.jobs'),
  JobWorker: new Token<JobWorker>('services.job-worker'),
  Scheduler: new Token<Scheduler>('services.scheduler'),
  Extensions: new Token<ExtensionRegistry>('services.extensions'),
  Parameters: new Token<ParameterStore>('services.parameters'),
} as const
