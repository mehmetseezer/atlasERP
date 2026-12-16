import { DomainError, ValidationError } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CreateNote, ListNotes } from '../../../contracts/index.ts'
import { validateCreateNoteForm } from '../validators/create-note.validator.ts'

/**
 * Controller yalnızca komut/sorgu üretip bus'a verir (PDF 3.8, 4.4); yetki,
 * şirket kapsamı ve transaction bus hattındadır. Görünümler Turbo ile
 * çalışır: aynı Edge partial'ı hem ilk sayfada hem Turbo Stream yanıtında
 * kullanılır (PDF 14.2).
 */
export async function listNotes(ctx: HttpRequestContext): Promise<HttpResponse> {
  const notes = await ctx.queries.ask(ListNotes, { limit: 50 })
  return respond.view('example::notes/index', { notes, createUrl: ctx.url('notes.store'), form: { title: '', body: '' } })
}

export async function createNote(ctx: HttpRequestContext): Promise<HttpResponse> {
  const createUrl = ctx.url('notes.store')
  try {
    const note = await ctx.commands.dispatch(CreateNote, validateCreateNoteForm(ctx.body))
    if (!ctx.acceptsTurboStream) return respond.redirect(ctx.url('notes.index'))
    return respond.turboStream([
      { action: 'remove', target: 'notes-empty' },
      { action: 'prepend', target: 'notes-list', template: 'example::notes/_note', data: { note } },
      { action: 'replace', target: 'note-form', template: 'example::notes/_form', data: { createUrl, form: { title: '', body: '' } } },
    ])
  } catch (error) {
    if (!(error instanceof ValidationError) && !(error instanceof DomainError)) throw error
    const form = { title: String(ctx.body.title ?? ''), body: String(ctx.body.body ?? '') }
    const data = { createUrl, form, error: error.message }
    if (ctx.acceptsTurboStream) {
      return respond.turboStream([{ action: 'replace', target: 'note-form', template: 'example::notes/_form', data }], 422)
    }
    const notes = await ctx.queries.ask(ListNotes, { limit: 50 })
    return respond.view('example::notes/index', { ...data, notes }, 422)
  }
}
