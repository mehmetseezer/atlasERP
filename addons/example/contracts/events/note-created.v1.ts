/** Integration event şeması: example.note-created.v1 */
export const NOTE_CREATED_V1 = 'example.note-created.v1'

export interface NoteCreatedV1 {
  readonly noteId: string
  readonly title: string
}
