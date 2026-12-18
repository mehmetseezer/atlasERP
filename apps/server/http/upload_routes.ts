/**
 * Dosya yükleyen modül route'larının kalıpları (RouteDefinition.uploads). Bodyparser yalnızca
 * bunlarda multipart gövdeyi işler; liste route'lar bağlanırken doldurulur (start/routes.ts).
 * Ayrı modüldedir: config dosyası farklı bir modül örneği olarak yüklense de dizi ortak kalır.
 */
export const uploadRoutes: string[] = []
