# Generator şablonları

`atlas module:new` ve `atlas make:entity` komutlarının şablonları (Mimari Kitapçık 9.4, Modül
Kitapçığı "Module builder"). Şablonlar TypeScript işlevleridir; tip denetiminden geçer ve
referans modüllerin (contacts, product, sales) kalıbını üretir.

- `module/` — module.json, composition root, tablolar, izin, menü, rotalar, çalışma alanı.
- `entity/` — migration, sözleşmeler, işleyiciler, controller, liste/kayıt/silme ekranları, test.
- `entity/lines.ts`: satırlı belgenin satır tablosu, tutar ve toplam hesabı, form satırları. Satırsız kaydın çıktısını
  değiştirmez; üretilmiş kayıtların birleştirmesi buna dayanır.
- `settings/`: şirket başına tek kayıtlık modül ayarları (`make:settings`).

Tanımın biçimi ve denetimi `src/definition.ts`, alan ve durum kuralları `src/fields.ts` ile `src/machine.ts`,
satır kuralları `src/lines.ts` içindedir; komut satırı da tanım dosyası da oradan geçer.

`make:entity` var olan dosyalara `// atlas:` işaretçilerinin önüne ekler. Tablo tipleri
`application/tables.ts` içinde ya da (stock gibi) `// atlas:table-types` işaretçisini taşıyan başka bir
`application/*.ts` dosyasında olabilir; işaretçi orada `interface ...Tables` gövdesinin sonunda durur.
İşleyicilere verilen tablo ifadesi index.ts'teki `xTables(ctx.data)` çağrısından çıkarılır:
`const t = xTables(ctx.data)` için `t`, `const deps = { t: xTables(ctx.data), ... }` için `deps.t`.
`make:command` ve `make:query` de aynı yerleşimi kullanır.

Kayıt bağlantısı (`relation`) alanı olan kayıtta `infrastructure/adapters/<kayıt>-refs.ts` de üretilir;
hedefin sorguları ve etiket alanları `src/relations.ts` ile contracts dosyalarından okunur.

Tarayıcı arayüzü (`apps/server/http/builder_routes.ts`) tanım dosyasını yazar ve aynı üreticileri çağırır.
