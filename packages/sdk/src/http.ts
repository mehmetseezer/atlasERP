import type { CommandBus, QueryBus, QueryDefinition } from './messages.ts'
import type { PanelSlot, RenderedPanel } from './extensions.ts'

/**
 * HTTP, view ve navigation kayıtları (PDF 3.10, Aşama 4). Modüller
 * framework'ü bilmez: route'u bu tiplerle tanımlar, AdonisJS adaptörü
 * (apps/server, L5) bunları router/middleware zincirine bağlar (PDF 3.8).
 * Controller yalnızca komut/sorgu üretip bus'a verir; iş kuralı yazılmaz.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * Deny-by-default (PDF 3.7, 8.1): her route ya bir permission bildirir ya da
 * açıkça public işaretlenir. Bildirimi olmayan route kayıt aşamasında reddedilir.
 *
 * `publicLink` dışarıya açık bağlantıdır (ADR-0042): oturum aranmaz ve kullanılmaz; yoldaki `:token` şirketi ve bu türdeki
 * kaydı (`ctx.linkedId`) belirler. Komut ve sorgular o şirkette sistem kimliğiyle çalışır: handler yalnızca bağlı kaydı işler.
 */
export type RouteAccess = { readonly permission: string } | { readonly public: true } | { readonly publicLink: string }

export type TurboStreamAction = 'append' | 'prepend' | 'replace' | 'update' | 'remove' | 'before' | 'after'

export interface TurboStream {
  readonly action: TurboStreamAction
  /** Hedef elemanın id'si. */
  readonly target: string
  /** Edge şablonu; aynı partial ilk sayfa yüklemesinde de kullanılır (PDF 14.2, 14.5). `remove` için gerekmez. */
  readonly template?: string
  readonly data?: Readonly<Record<string, unknown>>
}

export type HttpResponse =
  | {
      readonly kind: 'view'
      readonly template: string
      readonly data?: Readonly<Record<string, unknown>>
      readonly status?: number
    }
  | {
      readonly kind: 'redirect'
      readonly to: string
      readonly status?: 302 | 303
    }
  | { readonly kind: 'json'; readonly body: unknown; readonly status?: number }
  | {
      readonly kind: 'turbo-stream'
      readonly streams: readonly TurboStream[]
      readonly status?: number
    }
  /** Dosya indirme (dışa aktarma); `filename` Content-Disposition'a yazılır. */
  | {
      readonly kind: 'download'
      readonly filename: string
      readonly contentType: string
      readonly body: string | Uint8Array
      /** Resim ya da PDF tarayıcıda açılır ve kısa süre önbellekte kalır; başka türler yine indirilir. */
      readonly inline?: boolean
    }

/** Yüklenen dosya (yalnızca `uploads` route'larında; içerik belleğe okunmuş olarak gelir). */
export interface UploadedFile {
  readonly name: string
  readonly size: number
  readonly contentType: string
  readonly bytes: Uint8Array
  /** `documents`, `images` ve `print-images` route'larında dosya kabul edilmediyse nedeni; `bytes` boştur. */
  readonly error?: string
}

/** Route handler'ına verilen, framework'süz istek bağlamı. */
export interface HttpRequestContext {
  readonly method: HttpMethod
  /** Modül önekiyle birlikte istek yolu (örn. /example/notes). */
  readonly path: string
  readonly params: Readonly<Record<string, string>>
  readonly query: Readonly<Record<string, unknown>>
  /** Ayrıştırılmış gövde alanları (CSRF alanı ve method spoofing alanı çıkarılmış). */
  readonly body: Readonly<Record<string, unknown>>
  /** multipart/form-data ile gelen dosyalar (alan adına göre); yükleme yapmayan route'ta boş. */
  readonly files: Readonly<Record<string, UploadedFile>>
  /** Aynı alandan birden çok dosya seçildiyse hepsi, seçildiği sırayla */
  readonly fileLists: Readonly<Record<string, readonly UploadedFile[]>>
  /** Turbo Frame isteğiyse frame id'si (Turbo-Frame başlığı). */
  readonly turboFrame: string | undefined
  /** İstemci Turbo Stream yanıtı kabul ediyor mu. */
  readonly acceptsTurboStream: boolean
  /** Oturumdaki kullanıcı (varsayılan değer için; yetki yine bus'ta denetlenir). */
  readonly userId: string | undefined
  /** `publicLink` route'unda adresin bağlı olduğu kayıt */
  readonly linkedId?: string | undefined
  readonly commands: CommandBus
  readonly queries: QueryBus
  /** Kayıt ekranındaki genişleme yuvasına katkı yapan, kullanıcının görebildiği paneller (render edilmiş). */
  panels<I>(slot: PanelSlot<I>, input: I): Promise<RenderedPanel[]>
  /** Kullanıcı aktif şirkette bu izne sahip mi (düğmeleri göstermek için; yetki yine bus'ta denetlenir). */
  can(permission: string): Promise<boolean>
  /** Modülün kendi route adından URL üretir (örn. 'notes.index' → /example/notes). */
  url(routeName: string, params?: Readonly<Record<string, string | number>>): string
  /** Aynı adresin başkasına verilecek tam hâli (APP_URL ile) */
  fullUrl(routeName: string, params?: Readonly<Record<string, string | number>>): string
}

/** Etkinlik sekmesinin satırı; `text` değişen alanlar, yorum ya da dosya adıdır. */
export interface RecordTimelineItem {
  readonly title: string
  readonly icon: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}

/**
 * Kayıt sayfasının ortak yan paneli (Modül Kitapçığı 02, "Kurallar" 5): Bilgi, Etkinlik ve Ekler sekmelerini
 * (bildirilmişse Yazışma'yı da) host çizer. Panelin her isteğinde kayıt `read` ile okunur; kaydı göremeyen kullanıcı paneli de göremez.
 */
export interface RecordDefinition {
  /** Denetim kaydındaki kaynak türü (ör. `crm.lead`) */
  readonly type: string
  /** Kaydı kullanıcının yetkisiyle okuyan sorgu */
  readonly read: Pick<QueryDefinition<unknown, unknown>, 'kind' | 'name'>
  /** Sorgunun kayıt kimliğini beklediği alan; verilmezse `id` */
  readonly key?: string
  /** Dosya ekleme ve kaldırma izni (liste verilirse herhangi biri); yorum yazmak için kaydı görmek yeter */
  readonly edit: string | readonly string[]
  /** Alan adlarını bilen modülün kendi geçmişi; verilmezse işlem adları genel sözlükten yazılır */
  readonly timeline?: QueryDefinition<{ readonly id: string }, RecordTimelineItem[]>
  /** Verilirse panelde "Yazışma" sekmesi açılır: kayıttan e-posta yazılır, gönderimi izlenir (ADR-0024). */
  readonly messages?: RecordMessages
}

export interface RecordMessages {
  /** E-posta yazma izni; yazışmayı okumak için kaydı görmek yeter */
  readonly permission: string
  /** Alıcı kutusuna önerilen adres: `read` sorgusunun döndürdüğü kayıttaki metin alanı */
  readonly email?: string
}

/**
 * Liste sayfasının görünüm seçicisi (Modül Kitapçığı 02, "Kurallar" 4). "Tümü" ve kullanıcının kaydettiği görünümler
 * her listede bulunur; aşağıdakiler yalnızca listenin sorgusu `?mine=1` ve `?open=1` süzgecini uyguluyorsa açılır.
 */
export interface ListDefinition {
  /** "Benim kayıtlarım"; metin verilirse adı odur (ör. "Onayı bende olanlar") */
  readonly mine?: true | string
  /** "Açık kayıtlar": işi bitmemiş kayıtlar */
  readonly open?: true
}

export interface RouteDefinition {
  readonly method: HttpMethod
  /** Modül önekine göre yol; '/' modülün kök sayfasıdır (örn. '/notes', '/notes/:id'). */
  readonly path: string
  /** Modül içinde benzersiz ad; tam ad '<modül>.<ad>' olur. */
  readonly name: string
  readonly access: RouteAccess
  /**
   * Route dosya kabul eder mi (multipart/form-data). `true`: içe aktarma dosyası, en çok 5 MB. `documents` ve `images`:
   * kurulumun dosya sınırı (ATLAS_UPLOAD_MAX_MB); reddedilen dosya `error` taşır. `images` ayrıca resmi saklanacak
   * hâline getirir: yönü düzeltilir, küçültülür, çekim yeri gibi üst verileri atılır. `print-images` belgeye basılacak
   * resim (logo) içindir: ayrıca PDF'in kabul ettiği türe (PNG, JPEG) çevrilir ve daha küçük saklanır.
   */
  readonly uploads?: boolean | 'documents' | 'images' | 'print-images'
  /** Kayıt sayfası (`/…/:id`): ortak yan panel gösterilir. */
  readonly record?: RecordDefinition | undefined
  /** Liste sayfası: görünüm seçici gösterilir. */
  readonly list?: ListDefinition | undefined
  handle(ctx: HttpRequestContext): HttpResponse | Promise<HttpResponse>
}

export interface HttpRegistry {
  /** Modülün URL öneki (/<modül-id>). */
  readonly prefix: string
  route(definition: RouteDefinition): void
}

export interface NavigationItem {
  /** Modül içinde benzersiz kimlik; tam kimlik '<modül>.<id>' olur. */
  readonly id: string
  readonly label: string
  /** İkon sınıfı (örn. 'ti ti-notes') ya da modülün kökündeki icon.svg için 'svg:<modül>'. */
  readonly icon?: string
  /** Bağlanan route adı (modülün kendi route'larından). */
  readonly route: string
  /** Öğe yalnızca bu izne sahip kullanıcıya gösterilir; verilmezse route'un izni kullanılır. */
  readonly permission?: string
  readonly order?: number
  /** Yalnızca gruptaki öğede: modül menüsünde bu adlı gruba taşınır; grup yoksa açılır. */
  readonly menu?: string
  readonly children?: readonly NavigationItem[]
}

export interface NavigationRegistry {
  add(item: NavigationItem): void
}

/** Response yardımcıları: route handler'ları bunları döndürür. */
export const respond = {
  view(template: string, data?: Record<string, unknown>, status?: number): HttpResponse {
    return {
      kind: 'view',
      template,
      ...(data ? { data } : {}),
      ...(status ? { status } : {}),
    }
  },
  redirect(to: string, status: 302 | 303 = 303): HttpResponse {
    return { kind: 'redirect', to, status }
  },
  json(body: unknown, status?: number): HttpResponse {
    return { kind: 'json', body, ...(status ? { status } : {}) }
  },
  turboStream(streams: readonly TurboStream[], status?: number): HttpResponse {
    return { kind: 'turbo-stream', streams, ...(status ? { status } : {}) }
  },
} as const
