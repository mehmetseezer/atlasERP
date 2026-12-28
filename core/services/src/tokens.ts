import { Token } from '@atlas/core-kernel'
import type { SequenceService } from './sequences.ts'
import type { FileService } from './storage.ts'
import type { UserPhotoService } from './user-photos.ts'
import type { BackupService } from './backup.ts'
import type { PasswordService } from './passwords.ts'
import type { ActivityService } from './activity.ts'
import type { CorrespondenceService } from './correspondence.ts'
import type { PublicLinkService } from './public-links.ts'
import type { JobQueue, JobWorker, Scheduler } from './jobs.ts'
import type { ExtensionRegistry } from './extensions.ts'
import type { ParameterStore } from './parameters.ts'
import type { NotificationService } from './notifications.ts'
import type { MailGateway } from './mail.ts'
import type { NotificationMailer } from './notification-mailer.ts'
import type { RealtimeRelay } from './realtime.ts'
import type { CacheService } from './cache.ts'
import type { SavedViewService } from './saved-views.ts'
import type { TourService } from './tours.ts'
import type { PreferenceService } from './preferences.ts'
import type { LocaleService, TranslationCatalog } from './locales.ts'
import type { CustomFieldService } from './custom-fields.ts'

export const ServicesTokens = {
  Sequences: new Token<SequenceService>('services.sequences'),
  Files: new Token<FileService>('services.files'),
  UserPhotos: new Token<UserPhotoService>('services.user-photos'),
  Backups: new Token<BackupService>('services.backups'),
  Passwords: new Token<PasswordService>('services.passwords'),
  Activity: new Token<ActivityService>('services.activity'),
  Correspondence: new Token<CorrespondenceService>('services.correspondence'),
  PublicLinks: new Token<PublicLinkService>('services.public-links'),
  Jobs: new Token<JobQueue>('services.jobs'),
  JobWorker: new Token<JobWorker>('services.job-worker'),
  Scheduler: new Token<Scheduler>('services.scheduler'),
  Extensions: new Token<ExtensionRegistry>('services.extensions'),
  Parameters: new Token<ParameterStore>('services.parameters'),
  Notifications: new Token<NotificationService>('services.notifications'),
  Mail: new Token<MailGateway>('services.mail'),
  Mailer: new Token<NotificationMailer>('services.mailer'),
  Realtime: new Token<RealtimeRelay>('services.realtime'),
  Cache: new Token<CacheService>('services.cache'),
  SavedViews: new Token<SavedViewService>('services.saved-views'),
  Tours: new Token<TourService>('services.tours'),
  Translations: new Token<TranslationCatalog>('services.translations'),
  Locales: new Token<LocaleService>('services.locales'),
  Preferences: new Token<PreferenceService>('services.preferences'),
  CustomFields: new Token<CustomFieldService>('services.custom-fields'),
} as const
