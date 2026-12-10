import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const DiscussController = () => import('./controllers/discuss_controller.ts')

export default function discussRoutes() {
  // 💬 Tam Ekran Mesajlaşma & Ayarlar
  router
    .get('/', [DiscussController, 'index'])
    .as('discuss.index')
    .use(middleware.permission('discuss.view'))
  router
    .get('/settings', [DiscussController, 'settings'])
    .as('discuss.settings')
    .use(middleware.permission('discuss.view'))

  // 📡 JSON API (Yüzer Popup + Tam Ekran Ortak)
  router
    .get('/api/bootstrap', [DiscussController, 'bootstrap'])
    .as('discuss.api.bootstrap')
    .use(middleware.permission('discuss.view'))
  router
    .get('/api/channels/:id/messages', [DiscussController, 'messages'])
    .as('discuss.api.messages')
    .where('id', router.matchers.number())
    .use(middleware.permission('discuss.view'))
  router
    .post('/api/channels/:id/messages', [DiscussController, 'send'])
    .as('discuss.api.send')
    .where('id', router.matchers.number())
    .use(middleware.permission('discuss.send'))
  router
    .post('/api/channels', [DiscussController, 'createChannel'])
    .as('discuss.api.channels.create')
    .use(middleware.permission('discuss.channel.create'))
  router
    .post('/api/direct', [DiscussController, 'openDirect'])
    .as('discuss.api.direct')
    .use(middleware.permission('discuss.send'))
  router
    .post('/api/channels/:id/archive', [DiscussController, 'toggleArchive'])
    .as('discuss.api.channels.archive')
    .where('id', router.matchers.number())
    .use(middleware.permission('discuss.view'))
  router
    .post('/api/channels/:id/pin', [DiscussController, 'togglePin'])
    .as('discuss.api.channels.pin')
    .where('id', router.matchers.number())
    .use(middleware.permission('discuss.view'))
  router
    .post('/api/channels/:id/delete', [DiscussController, 'deleteConversation'])
    .as('discuss.api.channels.delete')
    .where('id', router.matchers.number())
    .use(middleware.permission('discuss.view'))
  router
    .post('/api/messages/:msgId/delete', [DiscussController, 'deleteMessage'])
    .as('discuss.api.messages.delete')
    .where('msgId', router.matchers.number())
    .use(middleware.permission('discuss.send'))
  router
    .post('/api/messages/:msgId/react', [DiscussController, 'toggleReaction'])
    .as('discuss.api.messages.react')
    .where('msgId', router.matchers.number())
    .use(middleware.permission('discuss.view'))
}
