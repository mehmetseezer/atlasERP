/**
 * Listelerin görünüm seçicisi (Modül Kitapçığı 02, "Kurallar" 4): hazır görünümler ("Tümü", "Benim kayıtlarım",
 * "Açık kayıtlar") ve kullanıcının kaydettiği görünümler. Görünüm, listenin sorgu metnidir (süzgeç, sayfa boyutu);
 * liste anahtarı route adıdır. Varsayılan görünümü olan kullanıcı listeyi onunla açar.
 */
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { AuthenticationError, AuthorizationError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { RuntimeTokens, type RegisteredRoute } from '@atlas/core-runtime'
import { SecurityTokens } from '@atlas/core-security'
import { ServicesTokens, type SavedView } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'

/** `?all=1`: varsayılan görünümü atlar */
const ALL = 'all'
const IGNORED = new Set(['page', ALL, 'saved', 'deleted'])

/** Sorgunun görünüm olarak karşılığı: sayfa numarası düşer, anahtarlar sıralanır. */
function stateOf(query: Readonly<Record<string, unknown>>, without: readonly string[] = []): string {
  const pairs = Object.entries(query).filter(
    ([key, value]) => typeof value === 'string' && value !== '' && !IGNORED.has(key) && !without.includes(key) && !(key === 'qf' && !query.q)
  ) as Array<[string, string]>
  return new URLSearchParams(pairs.sort(([a], [b]) => (a < b ? -1 : 1))).toString()
}

const savedState = (view: SavedView): string => {
  const query = (view.state as { query?: unknown } | null)?.query
  return typeof query === 'string' ? stateOf(Object.fromEntries(new URLSearchParams(query))) : ''
}
const hrefOf = (path: string, state: string) => `${path}?${state || `${ALL}=1`}`

/** Sorgusuz açılan listenin gideceği varsayılan görünüm */
export async function defaultViewOf(ctx: HttpContext, route: RegisteredRoute): Promise<string | undefined> {
  if (!route.definition.list || !ctx.atlas.principal?.userId || !ctx.atlas.companyId || Object.keys(ctx.request.qs()).length) return undefined
  const view = await atlasApplication().container.resolve(ServicesTokens.SavedViews).defaultFor(route.name)
  const state = view && savedState(view)
  return state ? hrefOf(route.path, state) : undefined
}

/** Seçicinin şablon verisi (`ui::components/page_header`) */
export async function listViewsOf(ctx: HttpContext, route: RegisteredRoute) {
  const { list } = route.definition
  if (!list || !ctx.atlas.principal?.userId || !ctx.atlas.companyId) return undefined
  const { path } = route
  const query = ctx.request.qs()
  const state = stateOf(query)
  // Hazır görünümde hızlı süzgeç ve sayfa boyutu seçimi değiştirmez.
  const plain = stateOf(query, ['q', 'qf', 'perPage'])
  const saved = await atlasApplication().container.resolve(ServicesTokens.SavedViews).list(route.name)
  const me = ctx.atlas.principal.userId
  const items = saved.map((v) => ({
    id: v.id,
    label: v.name,
    href: hrefOf(path, savedState(v)),
    active: state !== '' && savedState(v) === state,
    own: v.ownerId === me,
    hint: v.isDefault && v.ownerId === me ? __('Varsayılan') : v.shared ? __('Paylaşılan') : '',
  }))
  const current = items.find((v) => v.active)
  const ready = [
    { label: __('Tümü'), query: '' },
    ...(list.mine ? [{ label: list.mine === true ? __('Benim kayıtlarım') : list.mine, query: 'mine=1' }] : []),
    ...(list.open ? [{ label: __('Açık kayıtlar'), query: 'open=1' }] : []),
  ].map((v) => ({ label: v.label, href: hrefOf(path, v.query), active: !current && plain === v.query }))
  const active = current ?? ready.find((v) => v.active)
  return {
    label: active?.label,
    ready,
    saved: items,
    action: `/views/${route.name}`,
    state,
    remove: current?.own ? { name: current.label, action: `/views/${route.name}/${current.id}/delete` } : undefined,
  }
}

export function registerListViewRoutes(): void {
  const atlas = atlasApplication()
  const views = () => atlas.container.resolve(ServicesTokens.SavedViews)

  /** Listeyi açabilen kullanıcı görünüm kaydedebilir. */
  async function listOf(ctx: HttpContext): Promise<RegisteredRoute> {
    const { principal, companyId } = ctx.atlas
    if (!principal || !companyId) throw new AuthenticationError(__('Bu işlem için oturum açmanız gerekiyor.'))
    const route = atlas.container.resolve(RuntimeTokens.Presentation).route(String(ctx.params.name))
    if (!route?.definition.list) throw new NotFoundError(__('Liste bulunamadı.'))
    const { access } = route.definition
    if ('permission' in access && !(await atlas.container.resolve(SecurityTokens.Authorizer).can(principal, access.permission, companyId)))
      throw new AuthorizationError(__('Bu listeye erişim yetkiniz yok.'))
    return route
  }

  router
    .post('/views/:name', async (ctx) => {
      const route = await listOf(ctx)
      const input = (key: string) => String(ctx.request.input(key) ?? '')
      const name = input('name').trim()
      const state = stateOf(Object.fromEntries(new URLSearchParams(input('state'))))
      if (!state) throw new ValidationError(__('Kaydedilecek bir süzgeç yok; önce listeyi süzün.'))
      // Aynı ada yeniden kaydetmek kullanıcının kendi görünümünü günceller.
      const me = ctx.atlas.principal!.userId
      const same = (await views().list(route.name)).find((v) => v.ownerId === me && v.name === name)
      await views().save({
        listKey: route.name,
        name,
        state: { query: state },
        shared: input('shared') === '1',
        isDefault: input('default') === '1',
        ...(same ? { id: same.id } : {}),
      })
      return ctx.response.redirect().status(303).toPath(hrefOf(route.path, state))
    })
    .as('views.save')

  router
    .post('/views/:name/:id/delete', async (ctx) => {
      const route = await listOf(ctx)
      const id = String(ctx.params.id)
      if (!(await views().list(route.name)).some((v) => v.id === id)) throw new NotFoundError(__('Görünüm bulunamadı.'))
      await views().remove(id)
      return ctx.response.redirect().status(303).toPath(hrefOf(route.path, ''))
    })
    .as('views.delete')
}
