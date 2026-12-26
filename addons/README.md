# addons/

İş modülleri (base, contacts, product, sales, ...). Her modül `addons/<ad>/` altında
kendi `package.json` ve `module.json` dosyasıyla bir workspace paketidir.
Klasör yapısı ve import kuralları: Mimari Kitapçığı Bölüm 4.3–4.5.

Mimari kurallar (`npm run arch:check`):

- Addon'lar yalnızca `@atlas/sdk` ve `@atlas/kernel` paketlerini import eder; `core/`, `apps/`
  ve diğer `packages/*` asla.
- Başka bir modülden yalnızca `contracts/` import edilir ve bu yalnızca
  `infrastructure/adapters/` içinden yapılır.
- `domain/` yalnızca `@atlas/kernel` ve kendi `domain/` klasörünü import eder.
- `application/` `infrastructure/` ve `presentation/` klasörlerini import etmez.

## Modül ikonu

Modülün ikonu kendi klasörünün kökündeki `icon.svg` dosyasıdır (ör. `addons/sales/icon.svg`): 48×48 `viewBox`,
renkli, saydam zeminli; 20 px'te de okunmalıdır. Çizim soyuttur: iki dört katlı ya da kesişen yüzey modülün işini anlatır (üst üste katmanlar stok, kesişen iki çember müşteri ilişkileri); her modülün biçimi farklıdır. `registration/navigation.ts` içindeki modül öğesi onu
`icon: 'svg:<modül-id>'` ile kullanır; dosya yoksa modül kaydı hata verir. Uygulama dosyayı
`/addon-assets/<modül-id>/icon.svg` adresinden sunar. Alt menüler `ti ti-...` ikon sınıflarını kullanmaya devam eder.

## Ana sayfa bileşenleri

Modül ana sayfaya bileşen vermek için `registration/widgets.ts` yazar ve `index.ts` içinde `registerWidgets(ctx.widgets)`
çağırır (ör. `addons/crm/registration/widgets.ts`). Bileşen `stat`, `list` ya da `chart` biçimindedir, en az bir izin
bildirir ve verisini modülün sorgularından okur; görünümü host çizer. `suggest` verilen bileşen, düzenini değiştirmemiş
kullanıcının sayfasında küçük sayıdan büyüğe sıralanır (ADR-0035).

Karşılama alanına iki katkı verilir: bileşendeki `brief: 'geciken görev'` geciken satırları sayar,
`widgets.action({ label, route, order })` hızlı işlem düğmesi ekler; düğme yalnızca route'un izni olana görünür.
