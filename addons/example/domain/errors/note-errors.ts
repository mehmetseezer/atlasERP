import { DomainError } from '@atlas/kernel'

export class InvalidNoteTitleError extends DomainError {
  override readonly code: string = 'EXAMPLE_INVALID_NOTE_TITLE'
  override readonly httpStatus: number = 422
}
