import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as team from './controllers/team.controller.ts'
import * as teamMember from './controllers/team-member.controller.ts'
import * as category from './controllers/category.controller.ts'
import * as slaPolicy from './controllers/sla-policy.controller.ts'
import * as macro from './controllers/macro.controller.ts'
import * as mailbox from './controllers/mailbox.controller.ts'
import * as ticketReply from './controllers/ticket-reply.controller.ts'
import * as ticket from './controllers/ticket.controller.ts'
import * as ticketReports from './controllers/ticket-reports.controller.ts'
import * as ticketBoard from './controllers/ticket-board.controller.ts'
import { GetTeam } from '../../contracts/team.ts'
import { GetTeamMember } from '../../contracts/team-member.ts'
import { GetCategory } from '../../contracts/category.ts'
import { GetSlaPolicy } from '../../contracts/sla-policy.ts'
import { GetMacro } from '../../contracts/macro.ts'
import { GetMailbox } from '../../contracts/mailbox.ts'
import { GetTicket, GetTicketTimeline } from '../../contracts/ticket.ts'
import { GetArticle, GetArticleTimeline } from '../../contracts/article.ts'
import * as article from './controllers/article.controller.ts'
import * as articleReports from './controllers/article-reports.controller.ts'
import * as ticketWork from './controllers/ticket-work.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'teams.index': {},
  'team-members.index': {},
  'categories.index': {},
  'sla-policies.index': {},
  'macros.index': {},
  'mailboxes.index': {},
  'tickets.index': { mine: true, open: true },
  'articles.index': { mine: true, open: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'teams.show': { type: 'helpdesk.team', read: GetTeam, edit: 'helpdesk.team.update' },
  'team-members.show': { type: 'helpdesk.team-member', read: GetTeamMember, edit: 'helpdesk.team-member.update' },
  'categories.show': { type: 'helpdesk.category', read: GetCategory, edit: 'helpdesk.category.update' },
  'sla-policies.show': { type: 'helpdesk.sla-policy', read: GetSlaPolicy, edit: 'helpdesk.sla-policy.update' },
  'macros.show': { type: 'helpdesk.macro', read: GetMacro, edit: 'helpdesk.macro.update' },
  'mailboxes.show': { type: 'helpdesk.mailbox', read: GetMailbox, edit: 'helpdesk.mailbox.update' },
  'tickets.show': { type: 'helpdesk.ticket', read: GetTicket, edit: 'helpdesk.ticket.update', timeline: GetTicketTimeline },
  'articles.show': { type: 'helpdesk.article', read: GetArticle, edit: 'helpdesk.article.update', timeline: GetArticleTimeline },
  // atlas:records
}

/** Destek ekranları: /helpdesk/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('helpdesk.workspace.read'), workspace.index],
    ['GET', '/settings', 'settings.show', p('helpdesk.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('helpdesk.settings.manage'), settings.update],
    ['GET', '/teams', 'teams.index', p('helpdesk.team.read'), team.index],
    ['GET', '/teams/new', 'teams.new', p('helpdesk.team.create'), team.create],
    ['POST', '/teams', 'teams.store', p('helpdesk.team.create'), team.store],
    ['GET', '/teams/:id', 'teams.show', p('helpdesk.team.read'), team.show],
    ['POST', '/teams/:id', 'teams.update', p('helpdesk.team.update'), team.update],
    ['GET', '/teams/:id/delete', 'teams.delete', p('helpdesk.team.delete'), team.confirmDelete],
    ['POST', '/teams/:id/delete', 'teams.destroy', p('helpdesk.team.delete'), team.destroy],
    ['GET', '/team-members', 'team-members.index', p('helpdesk.team-member.read'), teamMember.index],
    ['GET', '/team-members/new', 'team-members.new', p('helpdesk.team-member.create'), teamMember.create],
    ['POST', '/team-members', 'team-members.store', p('helpdesk.team-member.create'), teamMember.store],
    ['GET', '/team-members/:id', 'team-members.show', p('helpdesk.team-member.read'), teamMember.show],
    ['POST', '/team-members/:id', 'team-members.update', p('helpdesk.team-member.update'), teamMember.update],
    ['GET', '/team-members/:id/delete', 'team-members.delete', p('helpdesk.team-member.delete'), teamMember.confirmDelete],
    ['POST', '/team-members/:id/delete', 'team-members.destroy', p('helpdesk.team-member.delete'), teamMember.destroy],
    ['GET', '/categories', 'categories.index', p('helpdesk.category.read'), category.index],
    ['GET', '/categories/new', 'categories.new', p('helpdesk.category.create'), category.create],
    ['POST', '/categories', 'categories.store', p('helpdesk.category.create'), category.store],
    ['GET', '/categories/:id', 'categories.show', p('helpdesk.category.read'), category.show],
    ['POST', '/categories/:id', 'categories.update', p('helpdesk.category.update'), category.update],
    ['GET', '/categories/:id/delete', 'categories.delete', p('helpdesk.category.delete'), category.confirmDelete],
    ['POST', '/categories/:id/delete', 'categories.destroy', p('helpdesk.category.delete'), category.destroy],
    ['GET', '/sla-policies', 'sla-policies.index', p('helpdesk.sla-policy.read'), slaPolicy.index],
    ['GET', '/sla-policies/new', 'sla-policies.new', p('helpdesk.sla-policy.create'), slaPolicy.create],
    ['POST', '/sla-policies', 'sla-policies.store', p('helpdesk.sla-policy.create'), slaPolicy.store],
    ['POST', '/sla-policies/defaults', 'sla-policies.defaults', p('helpdesk.sla-policy.create'), slaPolicy.loadDefaults],
    ['GET', '/sla-policies/:id', 'sla-policies.show', p('helpdesk.sla-policy.read'), slaPolicy.show],
    ['POST', '/sla-policies/:id', 'sla-policies.update', p('helpdesk.sla-policy.update'), slaPolicy.update],
    ['GET', '/sla-policies/:id/delete', 'sla-policies.delete', p('helpdesk.sla-policy.delete'), slaPolicy.confirmDelete],
    ['POST', '/sla-policies/:id/delete', 'sla-policies.destroy', p('helpdesk.sla-policy.delete'), slaPolicy.destroy],
    ['GET', '/macros', 'macros.index', p('helpdesk.macro.read'), macro.index],
    ['GET', '/macros/new', 'macros.new', p('helpdesk.macro.create'), macro.create],
    ['POST', '/macros', 'macros.store', p('helpdesk.macro.create'), macro.store],
    ['GET', '/macros/:id', 'macros.show', p('helpdesk.macro.read'), macro.show],
    ['POST', '/macros/:id', 'macros.update', p('helpdesk.macro.update'), macro.update],
    ['GET', '/macros/:id/delete', 'macros.delete', p('helpdesk.macro.delete'), macro.confirmDelete],
    ['POST', '/macros/:id/delete', 'macros.destroy', p('helpdesk.macro.delete'), macro.destroy],
    ['GET', '/mailboxes', 'mailboxes.index', p('helpdesk.mailbox.read'), mailbox.index],
    ['GET', '/mailboxes/new', 'mailboxes.new', p('helpdesk.mailbox.create'), mailbox.create],
    ['POST', '/mailboxes', 'mailboxes.store', p('helpdesk.mailbox.create'), mailbox.store],
    ['POST', '/mailboxes/check', 'mailboxes.check', p('helpdesk.mailbox.update'), mailbox.check],
    ['GET', '/mailboxes/:id', 'mailboxes.show', p('helpdesk.mailbox.read'), mailbox.show],
    ['POST', '/mailboxes/:id', 'mailboxes.update', p('helpdesk.mailbox.update'), mailbox.update],
    ['GET', '/mailboxes/:id/delete', 'mailboxes.delete', p('helpdesk.mailbox.delete'), mailbox.confirmDelete],
    ['POST', '/mailboxes/:id/delete', 'mailboxes.destroy', p('helpdesk.mailbox.delete'), mailbox.destroy],
    ['GET', '/tickets', 'tickets.index', p('helpdesk.ticket.read'), ticket.index],
    ['GET', '/tickets/mine', 'tickets.mine', p('helpdesk.ticket.read'), ticket.scope('mine')],
    ['GET', '/tickets/team', 'tickets.team', p('helpdesk.ticket.read'), ticket.scope('team')],
    ['GET', '/tickets/unassigned', 'tickets.unassigned', p('helpdesk.ticket.read'), ticket.scope('unassigned')],
    ['GET', '/tickets/new', 'tickets.new', p('helpdesk.ticket.create'), ticket.create],
    ['GET', '/tickets/export', 'tickets.export', p('helpdesk.ticket.export'), ticketReports.exportAll],
    ['GET', '/tickets/reports/summary', 'tickets.report-summary', p('helpdesk.ticket.report'), ticketReports.report('summary')],
    ['GET', '/tickets/reports/summary/export', 'tickets.report-summary-export', p('helpdesk.ticket.export'), ticketReports.exportReport('summary')],
    ['GET', '/tickets/board', 'tickets.board', p('helpdesk.ticket.read'), ticketBoard.board],
    ['POST', '/tickets', 'tickets.store', p('helpdesk.ticket.create'), ticket.store],
    ['GET', '/tickets/:id', 'tickets.show', p('helpdesk.ticket.read'), ticket.show],
    ['POST', '/tickets/:id', 'tickets.update', p('helpdesk.ticket.update'), ticket.update],
    ['GET', '/tickets/:id/delete', 'tickets.delete', p('helpdesk.ticket.delete'), ticket.confirmDelete],
    ['POST', '/tickets/:id/delete', 'tickets.destroy', p('helpdesk.ticket.delete'), ticket.destroy],
    ['POST', '/tickets/:id/take', 'tickets.take', p('helpdesk.ticket.take'), ticket.act('take')],
    ['POST', '/tickets/:id/wait', 'tickets.wait', p('helpdesk.ticket.wait'), ticket.act('wait')],
    ['POST', '/tickets/:id/resume', 'tickets.resume', p('helpdesk.ticket.resume'), ticket.act('resume')],
    ['POST', '/tickets/:id/resolve', 'tickets.resolve', p('helpdesk.ticket.resolve'), ticket.act('resolve')],
    ['POST', '/tickets/:id/reopen', 'tickets.reopen', p('helpdesk.ticket.reopen'), ticket.act('reopen')],
    ['POST', '/tickets/:id/close', 'tickets.close', p('helpdesk.ticket.close'), ticket.act('close')],
    ['POST', '/tickets/:id/cancel', 'tickets.cancel', p('helpdesk.ticket.cancel'), ticket.act('cancel')],
    ['POST', '/tickets/:id/move', 'tickets.move', p('helpdesk.ticket.read'), ticketBoard.move],
    ['POST', '/tickets/:id/reply', 'tickets.reply', p('helpdesk.ticket.reply'), ticketReply.reply],
    ['POST', '/tickets/:id/messages/:messageId/resend', 'tickets.resend', p('helpdesk.ticket.reply'), ticketReply.resend],
    ['GET', '/articles', 'articles.index', p('helpdesk.article.read'), article.index],
    ['GET', '/articles/new', 'articles.new', p('helpdesk.article.create'), article.create],
    ['GET', '/articles/export', 'articles.export', p('helpdesk.article.export'), articleReports.exportAll],
    ['POST', '/articles', 'articles.store', p('helpdesk.article.create'), article.store],
    ['GET', '/articles/:id', 'articles.show', p('helpdesk.article.read'), article.show],
    ['POST', '/articles/:id', 'articles.update', p('helpdesk.article.update'), article.update],
    ['GET', '/articles/:id/delete', 'articles.delete', p('helpdesk.article.delete'), article.confirmDelete],
    ['POST', '/articles/:id/delete', 'articles.destroy', p('helpdesk.article.delete'), article.destroy],
    ['POST', '/articles/:id/publish', 'articles.publish', p('helpdesk.article.publish'), article.act('publish')],
    ['POST', '/articles/:id/archive', 'articles.archive', p('helpdesk.article.archive'), article.act('archive')],
    ['POST', '/tickets/:id/merge', 'tickets.merge', p('helpdesk.ticket.merge'), ticketWork.merge],
    ['POST', '/tickets/:id/project', 'tickets.project', p('helpdesk.ticket.log-time'), ticketWork.project],
    ['POST', '/tickets/:id/time', 'tickets.time', p('helpdesk.ticket.log-time'), ticketWork.logTime],
    ['POST', '/tickets/:id/time/:entryId/delete', 'tickets.time-delete', p('helpdesk.ticket.log-time'), ticketWork.deleteTime],
    ['POST', '/tickets/:id/survey', 'tickets.survey', p('helpdesk.ticket.survey'), ticketWork.survey],
    ['GET', '/satisfaction', 'satisfaction.index', p('helpdesk.ticket.report'), ticketWork.satisfaction],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
