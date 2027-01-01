# Atlas ERP

Modüler, genişletilebilir ERP platformu — Modular Monolith, Clean + Hexagonal + DDD,
manifest tabanlı modül runtime'ı. Mimari: `Atlas_ERP_Mimari_Kitapcigi_v2.1` ve
[docs/adr](docs/adr/README.md).

> Yol haritası durumu (Bölüm 12.1): platform (Aşama 1-6) ve 16 iş modülü çalışıyor; iş modülleri
> Modül Kitapçığı sırasıyla ekleniyor (Aşama 9). Aşama 7'den eksik kalanlar: `module:graph`,
> `module:pack/verify`, `doctor`, `config:check`, `db:export/import`. PostgreSQL matrisi Faz B'dedir.

## Gereksinimler

- Node.js ≥ 24 (`.nvmrc`)
- npm ≥ 10 (Node ile birlikte gelir)

## Komutlar

| Komut                      | Açıklama                                                            |
| -------------------------- | ------------------------------------------------------------------- |
| `npm install`              | Bağımlılıkları kurar                                                |
| `npm run lint`             | ESLint (modüllerde ham veritabanı erişimi yasağı dahil)             |
| `npm run typecheck`        | TypeScript tip denetimi                                             |
| `npm run arch:check`       | dependency-cruiser mimari kuralları + manifest–import uyumu         |
| `npm run arch:verify`      | Kuralların ihlalleri gerçekten yakaladığını fixture'larla doğrular  |
| `npm run arch:graph`       | Bağımlılık grafiğini DOT formatında üretir                          |
| `npm run i18n:sync`        | Dil dosyalarını koddaki metinlere eşitler; `-- --locale de` yeni dil açar |
| `npm run i18n:check`       | Bağlanmamış metni ve eksik çeviriyi bildirir                        |
| `npm test`                 | Vitest birim testleri                                               |
| `npm run verify`           | Hepsini sırayla çalıştırır                                          |
| `npm run dev`              | HTTP sunucusu (Vite HMR + hot-hook, yalnızca geliştirme)            |
| `npm run demo`             | Örnek şirketi ayrı veritabanına (`var/demo`) doldurur ve uygulamayı onunla açar; giriş bilgisi ekrana yazılır (ADR-0069) |
| `npm run demo:reset`       | Demoyu siler ve bugünün tarihine göre yeniden doldurur             |
| `npm start -w @atlas/server` | HTTP sunucusu (üretim); gözetmen altında çalışır, Modüller ekranından yeniden başlatılabilir |
| `npm run build:assets`     | Arayüz varlıklarının üretim derlemesi (`apps/server/public/assets`) |
| `npm run atlas -- <komut>` | Modül Oluşturucu: `module:new`, `make:*`, `module:validate` (aşağıda); tarayıcıdan `/_dev/builder` |

## Module builder (Modül Oluşturucu)

Referans modüllerin (contacts, product, sales) kalıbıyla yeni modül ve kayıt türü üretir. Çıktı
repoya commit edilen kaynak koddur; iş kuralları sonra elle eklenir.

```
npm run atlas -- module:new stock --name "Stok" --icon-shape steps --icon-color orange
npm run atlas -- make:entity stock warehouse --label "Depo" --plural-label "Depolar" \
  --fields "code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite,active:bool=Etkin"
npm install
node apps/server/bin/console.ts modules:install stock --enable
```

Alan biçimi `ad:tür[!][~varsayılan][=Etiket]`; `!` zorunlu demektir, varsayılan yeni kayıt formunu doldurur
(`active:bool~true=Etkin`, `openedOn:date~today=Tarih`). Türler: `text`, `code` (büyük harf, şirket
içinde benzersiz), `textarea`, `int`, `decimal`, `money`, `date`, `bool`, `select(...)`, `relation(...)`,
`number(...)`, `secret(...)`. SQL sözcüğüyle çakışan alanın kolonu `_value` ile biter (`limit` alanı, `limit_value` kolonu). `make:entity` bir kayıt
türü için migration, sözleşmeler, oluştur/güncelle/sil komutları, liste ve kayıt sorguları, liste,
kayıt ve silme ekranları, izinler, menü ve birim testi üretir; modülün kayıt dosyalarına
`// atlas:` işaretçilerinden bağlanır (işaretçileri silmeyin). `--dry-run` yazmadan gösterir,
`--json` betikler için çıktı verir. Kurulu bir modüle kayıt türü eklendiyse
`modules:upgrade <id>` yeni migration'ı uygular.

**Modül ikonu.** `module:new` modülün klasörüne soyut bir `icon.svg` çizer. Biçim (`--icon-shape`) ve renk
(`--icon-color`) seçilmezse modül kodundan belirlenir; seçenekler `npm run atlas` yardımında ve tarayıcıdaki formda
görülür. Dosya sonradan elle değiştirilebilir (`addons/README.md`, "Modül ikonu").

**Seçim listesi ve kayıt bağlantısı.** Seçenekler ve hedef kayıt parantez içinde verilir:

```
npm run atlas -- make:entity stock shipment --label "Sevkiyat" --fields "title:text!=Başlık,\
priority:select(low=Düşük|high=Yüksek)!=Öncelik,warehouseId:relation(warehouse)!=Depo,\
partnerId:relation(contacts.partner)=Cari"
```

`relation(warehouse)` aynı modülün, `relation(contacts.partner)` başka modülün kaydına bağlanır; formda
aramalı seçim, listede kaydın kodu ve adı görünür. Kaydederken bağlı kaydın varlığı denetlenir. Aynı
modülde bağlı kayıt silinemez (foreign key). Başka modül yalnızca `contracts` sorgularıyla okunur
(`List...` ve `{ id }` alan `Get...` gerekir), modül `module.json` ve `package.json` bağımlılıklarına
eklenir (sonra `npm install`) ve foreign key kurulmaz. İsteğe bağlı bağımlılığa ve döngü kuracak modüle bağlanılmaz. "Pasif kayıt seçilemez" gibi kurallar elle eklenir.

**Durum makinesi.** `--states` ve `--transitions` verilirse kayda `status` kolonu, her geçiş için bir
komut (`stock.approve-transfer.v1`) ve izin (`stock.transfer.approve`), kimlik bandında süreç adımları
ve işlem bölmesinde "Süreç" düğmeleri üretilir. Duruma uymayan düğme pasif görünür ve nedenini
yazar; kayıt yalnızca ilk durumdayken düzenlenir ve silinir. Etiketten sonra `@Grup` yazılırsa düğme
işlem bölmesinde o başlığa girer (`approve=Onayla@Onay:draft>approved`).

```
npm run atlas -- make:entity stock transfer --label "Transfer" --fields "code:code!=Kod" \
  --states "draft=Taslak,approved=Onaylandı,cancelled=İptal" \
  --transitions "approve=Onayla:draft>approved,cancel=İptal et:draft|approved>cancelled"
```

**Belge numarası.** `no:number(TL-{YYYY}-{SEQ:5})=Talep no` alanı kaydedince numara serisinden verilir
(`TL-2026-00001`), formda elle girilmez ve değişmez. Biçimde `{YYYY}`, `{MM}` ve `{SEQ:n}` kullanılır; yıl ya da
ay geçiyorsa seri o dönemde baştan başlar. Seri modülün `index.ts` dosyasında `ctx.sequences.define` ile tanımlanır.

**Satırlı belge.** `--lines` verilirse kayıt başlık ve satırlardan oluşur: teklif, sipariş, fatura, fiş gibi. Satırlar
kayıtla aynı formda düzenlenir ve tek komutla kaydedilir; listede gönderilmeyen satır silinir, kalan satır kimliğini korur.

```
npm run atlas -- make:entity stock order --label "Sipariş" --plural-label "Siparişler" \
  --fields "no:number(SP-{YYYY}-{SEQ:5})=Sipariş no,customer:text!=Müşteri" \
  --lines "warehouseId:relation(warehouse)!=Depo,qty:decimal!~1=Miktar,unitPrice:money!=Birim fiyat" \
  --line-amount "qty*unitPrice=Tutar" --line-totals "qty=Toplam miktar,amount=Genel toplam" \
  --states "draft=Taslak,confirmed=Onaylandı" --transitions "confirm=Onayla:draft>confirmed!"
```

Satır alanları `--fields` biçimindedir; `code` ve `number` satırda kullanılmaz. `--line-amount` satır tutarını miktar × fiyat
olarak hesaplar ve kuruşa yuvarlar. `--line-totals` verilen alanları toplar; toplam belgede saklanır, kayıtta ve listede
görünür. Bölümün adı `--lines-label` ile değişir. Geçişin sonundaki `!` düğmeyi yalnızca belge tamken çalıştırır (en az bir
satır); durumu olmayan belgede aynı denetim kaydederken yapılır. Bir belgede en çok 500 satır olur.

**Durum kuralları.** Tanım dosyasında ve arayüzde: durumda `"editable": true` kaydın o durumda da düzenlenmesini sağlar
(silme yalnızca ilk durumdadır); düğmede `"requireFields": ["lostReasonId"]` alanlar boşken düğmeyi çalıştırmaz. Olayla
gelen geçişte alan boşsa durum değişmez, etkinliğe not düşülür. Durumda `"tone"` rozet rengidir (`neutral`, `info`,
`success`, `warning`, `danger`); `"aside": true` iptal, ret ve beklemede gibi yan durumdur, kayıt orada değilse süreç
adımlarında görünmez. Adımlarda yalnızca kaydın geçmesi zorunlu durumlar tamamlandı işaretlenir.

**Alan ve düğme kuralları.** Tanım dosyasında ve arayüzde (alanın "Ek ayarlar" düğmesi, düğmenin "Basınca sorar" satırı):

| Yer | Anahtar | Etkisi |
| --- | --- | --- |
| Alan | `"readOnly": true` | Değerini düğme, olay ya da elle yazılan kod yazar; formda okunur, komut girdisinden alınmaz |
| Sayı alanı | `"min": "0"`, `"max": "100"` | Sınırlar dahildir. Satır ve ayar alanlarında da geçerlidir |
| Alan | `"showWhen": {"field": "kind", "values": ["card"], "required": true}` | Alan yalnızca seçim listesi ya da evet/hayır alanı bu değerdeyken görünür. Görünmeyen alan boş kaydedilir; `required` göründüğünde zorunlu kılar |
| Düğme | `"ask": [{"field": "reason", "required": true}]` | Basınca iletişim kutusu açılır; yazılanlar durumla birlikte kaydedilir ve düğmenin çağırdığı komutta kullanılabilir. Panoda bu düğme sürüklemeyle çalışmaz |
| Alan | `"permission": "cost"` | Değeri yalnızca `<modül>.<kayıt>.read-cost` izni olan görür ve değiştirir; izni olmayana sunucudan gönderilmez, kaydı düzenlerse korunur. Zorunlu, kod ya da evet/hayır alanında, raporda, olayda ve düğme kutusunda kullanılmaz. Sonradan kaldırılamaz (ADR-0023) |
| Düğme | `"bulk": true` | Listede işaretlenen kayıtlarda birlikte çalışır. Her kayıt tekli düğmenin izni ve kurallarıyla, ayrı işlemde ilerler; yapılamayanlar nedeniyle listelenir |
| Kayıt | `"menu": "Kurulum"` | Kaydın ekranları menüde bu adlı grupta durur; verilmezse "Kayıtlar" |

**Kayıt tasarımı.** Tanım dosyasında ve arayüzde ("Ekran ve kurallar" bölümü, alanın "Ek ayarlar" düğmesi). Verilmeyen
anahtar üretilen dosyaları değiştirmez (ADR-0037).

| Yer | Anahtar | Etkisi |
| --- | --- | --- |
| Alan | `"section": "İletişim"` | Alanın formdaki bölümü. Verilmezse kaydın adını taşıyan ilk bölüm, uzun metinde "Notlar" |
| Alan | `"help": "Fatura bu adrese gider"` | Formda alanın altında duran açıklama |
| Metin alanı | `"format": "email"` | `email`, `phone`, `url` ya da `time` (SS:DD); sunucuda da denetlenir. `--fields` içinde `email:text(email)`. Satır ve ayar alanlarında da geçerlidir |
| Kayıt | `"title": "customer"` | Kaydı ekranda, bildirimde ve bağlantı listelerinde tanıtan metin, kod ya da numara alanı |
| Kayıt | `"unique": [{"fields": ["teamId", "userId"]}]` | Bu alanların hepsi aynı olan ikinci kayıt açılmaz; biri boşsa denetlenmez. En çok 4 alan. Sonradan eklenirken tekrar eden kayıt varsa veritabanı güncellemesi durur, veri değişmez |
| Kayıt | `"list": {"columns": ["startsOn", "customer"], "sort": {"field": "startsOn", "desc": true}}` | Listenin sütunları (en çok 10) ve ilk sırası; `createdAt` ve `updatedAt` ile de sıralanır |
| Kayıt | `"copy": true` | "Kopyala" düğmesi yeni kayıt formunu bu kaydın değerleri ve satırlarıyla açar; kod, numara, gizli, izne bağlı ve tek başına benzersiz alanlar boş gelir |

**Gizli alan.** `nationalId:secret(tckn)=TCKN`, `iban:secret(iban)=IBAN`; pasaport numarası gibi değerler için `secret(text)`.
Kolon şifrelidir; liste, form, rapor çıktısı ve sözleşme maskeli değeri taşır (ADR-0017). Kaydı düzenleyen açık değeri görmez:
maskeli değer olduğu gibi kaydedilirse eskisi korunur, değiştirmek için tamamı yazılır, boşaltılırsa silinir. "Gizli alanları
göster" düğmesi `<modül>.<kayıt>.reveal` izni ister ve her görüntüleme denetim kaydına yazılır. TCKN ve IBAN listede yalnızca
tam değerle aranır. Satırda, ayarda, hazır kayıtta, olayda, düğme kutusunda ve düğmenin çağırdığı komutta kullanılmaz. Metin alanı sonradan gizliye
çevrilebilir (duran değerler açılışta şifrelenir, eski denetim kayıtları değişmez); tersi yapılamaz.

Vergi, iskonto, maliyet ve borç/alacak dengesi üretilmez. Yeri `domain/<kayıt>.ts` dosyasıdır: satır tutarı, toplamlar ve
belge denetimi oradaki işlevlerden geçer; elle yazılan kural sonraki güncellemelerde korunur.

**Modüller arası erişim.** Kayıt başka modüllerle yalnızca onların `contracts` klasöründen konuşur; üretilen kod bu
importları `infrastructure/adapters/` içinde tutar. `contracts:list <modül>` modülün kullanabileceği komutları, olayları ve
panel yuvalarını girdileriyle listeler.

```
npm run atlas -- contracts:list service
npm run atlas -- make:entity service order --label "Servis fişi" --plural-label "Servis fişleri" \
  --fields "name:text!=Konu,partnerId:relation(contacts.partner)!=Cari,invoiceId:relation(finance.invoice)=Fatura" \
  --lines "note:text!=Açıklama,qty:decimal!=Miktar,unitPrice:money!=Birim fiyat" \
  --line-amount "qty*unitPrice=Tutar" --line-totals "amount=Toplam" \
  --states "draft=Taslak,confirmed=Onaylandı,invoiced=Faturalandı,closed=Kapandı" \
  --transitions "confirm=Onayla:draft>confirmed!,invoice=Faturala:confirmed>invoiced,close=Kapat:invoiced>closed" \
  --lookups "partnerId.taxNumber=Vergi no" --approval "confirm=amountTotal" \
  --calls '{"invoice":{"command":"finance.create-invoice.v1","result":"invoiceId","input":{"partnerId":"$partnerId",
    "lines[].description":"$line.note","lines[].qty":"$line.qty","lines[].unitPrice":"$line.unitPrice"}}}' \
  --listens '[{"id":"invoice-posted","event":"finance.invoice-posted.v1","action":"update",
    "match":{"path":"invoiceId","field":"invoiceId"},"transition":"close"}]' \
  --panel-slot --panels "contacts.partner-panel:partnerId=partnerId=Servis fişleri"
```

| Bayrak | Üretir |
| --- | --- |
| `--lookups` | Bağlı kaydın alanları kayıt ekranında; görme izni olmayan kullanıcıda gizlenir |
| `--calls` | Düğme başka modülün komutunu aynı işlemde çalıştırır: komut hata verirse durum da değişmez |
| `--listens` | Olay gelince kaydı günceller (`update`) ya da yeni kayıt açar (`create`); aynı olay bir kez işlenir |
| `--panels` | Kayıtlar başka kaydın ekranında (bu modülde ya da başka modülde) liste olarak görünür |
| `--panel-slot` | Kaydın ekranı başka modüllerin panellerine açılır; sonradan kapatılamaz |
| `--approval` | Düğme önce Sistem yönetimi › Onay kuralları'na sorulur (belge türü `<modül>.<kayıt>-<düğme>`). Eşleşen kural varsa kayıt "Onay bekliyor" olur; onaylanınca ilerler, reddedilince eski durumuna nedeniyle döner |

Değerler `$alan`, `$line.alan`, `$today` ya da sabit metindir; `roles[]` gibi tek değerli listede sabitler virgülle ayrılır.
Çağrıya `"once":true` eklenirse sonuç alanı dolu kayıtta komut çalışmaz. Satırsız kayıttan açılan belgenin satırları boş gelir.
Hedef komutun alan hataları, değerin geldiği alanın adıyla gösterilir. Bağımlılık kuralları (Modül Kitapçığı Bölüm 1) aynen
geçerlidir: eksik bağımlılık `module.json` dosyasına eklenir; döngü kuran ya da isteğe bağlı bağımlılığa giden erişim ve
`contracts` dışındaki her şey reddedilir. Panel yuvası olan yerleşik ekranlar: cari, ürün, satış siparişi, satın alma siparişi, fatura.

**Kayıt paneli ve liste görünümleri.** Route dosyasındaki `RECORDS` kaydı sayfaya ortak Bilgi, Etkinlik ve Ekler
panelini, `LISTS` kaydı listeye görünüm seçiciyi ("Tümü", "Benim kayıtlarım", "Açık kayıtlar", kaydedilen görünümler)
ekler. `mine` ve `open` yalnızca sorgu `tablePage` `views` süzgeçlerini veriyorsa bildirilir. Üretilen kayıtlarda ikisi de
hazır gelir; elle yazılan modülde `platform-rules.e2e.test.ts` eksik sayfayı söyler.

**Görünüm ve otomasyon.** Aşağıdaki bölümler tanım dosyasına ya da `--features` bayrağına JSON olarak yazılır; arayüzde aynı
adlı bölümdedir. Kullanılmayan bölüm üretilen koda hiçbir şey eklemez.

```
npm run atlas -- make:entity service job … --features '{"board":{"by":"status","amount":"amountTotal"},
  "ownership":{"field":"ownerId"},"calendar":{"date":"dueOn"},"timeline":true,
  "notifies":[{"id":"assigned","on":"change:ownerId","to":["ownerId"],"title":"İş size verildi"}],
  "reminders":[{"id":"due","date":"dueOn","to":["ownerId"],"title":"Termin yarın","days":1,"states":["open"]}]}'
```

| Bölüm | Üretir |
| --- | --- |
| `publishes` | Kayıt açılınca (`create`), alan değişince (`change:<alan>`) ya da düğme çalışınca olay yayımlar; sözleşmesi `contracts/events/` altındadır. Sonradan kaldırılamaz |
| `notifies` | Aynı anlarda kayıttaki kullanıcı alanlarına bildirim. Sahip değişince eski ve yeni sahip bilgilendirilir |
| `reminders` | Tarihten `days` gün önce (eksi değer: sonra) günlük hatırlatma. Her sabah 08.00'de çalışır; `ATLAS_<MODÜL>_<KAYIT>_REMINDERS_CRON` ile değişir. Alanlar saatsiz tarih olduğu için "15 dakika önce" üretilmez |
| `timeline` | Etkinlik akışını kayıt ekranında gösterir |
| `ownership` | Kullanıcı yalnızca sahibi olduğu kaydı görür ve değiştirir; liste, rapor, CSV, pano ve doğrudan sorgu aynı kurala uyar. Herkesi görmek için `….read-all` izni gerekir. Alan salt okunursa sahibi elle yazılan kural belirler (örnek: aracın sürücüsü); sahipsiz kaydı yalnızca `….read-all` görür |
| `ownership.team` | `{"field":"crewId","members":"crew-member","lead":"leadId"}`: kullanıcı üyesi (ya da lideri) olduğu ekibin kayıtlarını da görür. `members`, aynı modülde ekibe ve `base.user`'a birer bağlantısı olan kayıttır; `field` `"id"` ise kaydın kendisi ekiptir. Sonradan eklenir, kaldırılamaz (ADR-0023) |
| `bulkDelete` | Listede işaretlenen kayıtları birlikte siler |
| `messages` | Yan panelde "Yazışma" sekmesi: kayıttan e-posta yazılır, gönderimi izlenir. `{"email":"email"}` alıcıyı kaydın metin alanından önerir; yazmak `….write-message` izni ister. Sonradan kapatılamaz (ADR-0024) |
| `board` | Kanban ekranı. `by: "status"` ise sürüklemek o geçişin düğmesini çalıştırır; aynı modüldeki bir bağlantı verilirse sütunlar o kayıtlardır. Reddedilen kart yerine döner ve nedeni gösterilir |
| `calendar` | Tarih alanına göre aylık takvim |
| `measures` | İki sayının çarpımı (`percent` ile yüzdesi), `"op": "plus"` ile toplamı ya da `"op": "minus"` ile farkı; listede, panoda ve raporda toplanır |
| `requiredBy` | Bağlı kayıttaki evet/hayır alanı açıksa bu kayıtta bir alanı zorunlu kılar (aşamaya özgü zorunlu alanlar) |
| `customFields` | Şirketin tanımladığı özel alanlar. Sonradan kaldırılamaz |

Alanda `"copyFrom": "stageId.probability"` bağlı kayıt seçilince değerini getirir; kullanıcı bağlantısında varsayılan `me`
(`~me`) oturumdaki kullanıcıdır. Raporda `"states": ["open"]` yalnızca o durumdaki kayıtları sayar. Kendi kayıtları kuralı
var olan bir kayda eklenirse `read-all` izni olmayan roller başkalarının kayıtlarını artık görmez; izni rollere ayrıca verin.

**Raporlar ve dışa aktarma.** `--export` listeye "Dışa aktar" (CSV) düğmesini, `--reports` ölçütlü rapor ekranını ekler:
dönem, süzgeç, gruplama, kırılım, tıklanınca listeyi açan grafikler, toplam ve aynı ölçütlerle CSV.

```
npm run atlas -- make:entity service order … \
  --reports '[{"id":"summary","label":"Servis özeti","date":"openedOn","groups":["partnerId","month"],"totals":["amountTotal"]}]'
```

`filters`, `groups` ve `totals` verilmezse kaydın uygun bütün alanlarından gelir; `date` verilmezse açılış tarihine bakılır.
Seçenek, bağlantı, evet/hayır ve durum süzülür; bunlar, metin alanları ve ay (`month`) gruplanır; sayılar, tutarlar ve satır
toplamları toplanır. İzinler ayrıdır (`….report`, `….export`). Kâr ya da yaşlandırma gibi hesaplar iş kuralıdır, üretilen
`application/<kayıt>-reports.ts` içindeki `RULES` tablosuna elle eklenir. Satır alanına göre gruplama üretilmez. Listeden
dışa aktarma bütün kayıtları verir, süzülmüş CSV rapordan alınır.

**Sayfa tasarımı.** `/_dev/builder` ekranında modülün "Yeni sayfa" düğmesi sürükle-bırak tasarım ekranını açar: öğeler
aranabilir gruplardadır: yerleşim (kolon, kart, sekme, açılır bölüm), sayılar, grafikler (zaman, karşılaştırma, pay ve akış, dağılım; 25 tür), kayıtlar (tablo, liste, kart,
zaman çizelgesi, pano, takvim), süzgeç, metin ve görsel, eylem, geri bildirim. Sayfanın adı
başlığın üstüne tıklanıp yazılır; blok sürüklerken bırakılacak yer çizgiyle görünür, Escape vazgeçer. Tuval, sayfanın
kendisiyle aynı Edge partial'larıyla ve gerçek kayıtlarla çizilir. Tanım `addons/<modül>/builder/pages/<sayfa>.json` dosyasındadır; komut
satırından `make:page <modül> --from sayfa.json [--update]` aynı işi yapar.

Kaynaklar modülün ve bağımlı olabileceği modüllerin liste sorgularıdır. Sayfanın izni (`<modül>.<sayfa>-page.read`) ve her
kaynağın kendi izni denetlenir; kaynağı göremeyen kullanıcıda blok gizlenir. Elle yazılmış modüllerin alanları
sözleşmedeki adlarıyla listelenir, sayı ve tarih alanı addan tanınır. Blok türleri `packages/ui/registry.json` içindeki
`page` alanından gelir. Sayfaların neden kaynak kodda durduğu ADR-0014'tedir.

Seçili öğenin "Stil" sekmesinde hazır ayarlar, "Kod" sekmesinde kendi CSS'i ve JS'i vardır. CSS yalnızca o öğeye uygulanır;
JS `el` ve `signal` ile çalışır ve sayfayı açan herkesin oturumunda koşar, PR'da gözden geçirilmelidir (ADR-0016).

**Hazır kayıtlar.** `--seeds '[{"code":"KG","name":"Kilogram"}]'` verilirse liste ekranında "Hazır kayıtları ekle"
düğmesi çıkar. Kayıt koddan tanınır (zorunlu bir `code` alanı gerekir): eksik olan eklenir, var olana dokunulmaz.

**Tanıtım turu.** Üst çubuktaki soru işareti açık sayfanın öğelerini sırayla anlatır; tur kendiliğinden yalnızca ana sayfada, kullanıcı
başına bir kez başlar (ADR-0062). Ortak parçalar kendiliğinden anlatılır. Modülün ve sayfalarının metni `addons/<modül>/resources/tours.json` dosyasındadır; modül
sayfasındaki "Tanıtım turu" düğmesinden düzenlenir. Elle yazılan şablonda bir yer `data-tour="ad"` ile işaretlenip `mark:ad` hedefiyle gösterilir.

**Tanım dosyası.** `make:entity` her üretimde kaydın tanımını `addons/<modül>/builder/<kayıt>.json` dosyasına yazar;
dosya commit edilir. `make:entity <modül> --from tanım.json` aynı biçimden üretir ve komut satırıyla aynı
denetimlerden geçer.

**Üretilmiş kaydı değiştirme.** `make:entity <modül> --from tanım.json --update` kaydı yeni tanıma taşır: alan, durum,
düğme, seçenek ve hazır kayıt ekler, etiket ve varsayılanları değiştirir. Elle eklenen kod korunur: dosya, eski tanımın
üretimiyle karşılaştırılıp yalnızca değişen satırlar yazılır. Aynı satır elle de değiştirilmişse yazmaz ve bildirir;
`--allow-conflicts` iki sürümü git işaretleriyle bırakır. Tablo değişiyorsa yeni migration yazılır. Dolu tabloya zorunlu
alan eklerken mevcut kayıtların değeri `--backfill '{"alan":"değer"}'` ile, yoksa alanın varsayılanından gelir. Satır
alanı `lines.alan` diye yazılır; satırı olmayan kayda sonradan satır, tutar ve toplam da eklenebilir. Alan,
durum ve seçenek silinmez, alan türü değişmez. Builder'ın kendi kalıbı değişirse
üretilmiş kayıtlar kendiliğinden yenilenmez; güncelleme yalnızca tanımdaki farkı yazar. `make:settings --from ... --update` ayarlar için aynısını yapar.

**Arayüz.** `apps/server/.env` içinde `ATLAS_MODULE_BUILDER=true` iken menüde "Modül Oluşturucu" görünür
(`/_dev/builder`, `base.settings.manage` izni ister). Modül, kayıt türü (satırları, toplamları, durum akışı ve diğer modüllerle bağlarıyla) ve ayar ekranı tarayıcıdan tasarlanır; yazmadan
önce değişecek dosyalar satır satır gösterilir. "Kur ve etkinleştir" ve "Veritabanını güncelle" düğmeleri
`modules:install` ve `modules:upgrade` komutlarını çalıştırır; yeni kod sunucu yeniden başlayınca yüklenir. Üretimde
açılırsa uygulama başlamaz.

Düzenleyicide "Önizleme" formu ve listeyi örnek değerlerle, dosya yazmadan gösterir. "Toplu ekle" yapıştırılan satırlardan ya da
Excel başlığından alan çıkarır ve türünü adından tahmin eder. Alanlar tutamacından sürüklenerek sıralanır. Modül sayfasındaki
"Tasarımı kopyala" yeni kayıt türünü var olan tasarımdan başlatır.

Menüdeki sayfalar: Başlangıç, Hazır programlar, Modüller, Kayıt türleri, Süreçler, Sayfalar, Sorgular, İlişki haritası, Denetim ve Rehber.
Kayıt türü düzenleyicisinde az kullanılan bölümler kapalı gelir. "Tanım metni" tanım dosyasının tamamını gösterir; oradan da düzenlenir.

**Sorgu.** "Sorgular" birden çok tabloyu birleştirip liste, rapor (gruplar ve toplamlar) ya da grafik çıkarır; sonuç menüde bir sayfadır.
Bağlantıyı ekran önerir. Yalnızca okur, tablolardan birini görme izni olmayan kullanıcı sonucu göremez (ADR-0060).

**Program.** "Hazır programlar" altı örnekten (servis, randevu, ödünç, kurs, kira, iç talep) ya da boş başlayarak bir modülü ve bağlı
kayıt türlerini tek önizlemeyle üretir (ADR-0059). Tablolar düz yazıyla da anlatılır: her satır bir alandır, başka tablonun adını
taşıyan alan ona bağlanır, `Açık > Yapılıyor > Bitti | İptal` süreci kurar. Örnekler `packages/cli/templates/programs` içindedir.

**Alanlar arası kurallar.** Tanım dosyasındaki `checks` kaydederken denetlenir; düğmenin `when` koşulları sağlanmadan düğme çalışmaz,
`set` alanları düğmeye basınca yazılır (ADR-0058):

```json
"checks": [{ "field": "bitis", "op": "gte", "other": "baslangic" }],
"transitions": [{ "id": "kapat", "from": ["acik"], "to": "kapali",
  "when": [{ "field": "tutar", "op": "gt", "value": "0", "message": "Önce tutarı girin." }],
  "set": { "kapanis": "$today", "kapatanId": "$me" } }]
```

Karşılaştırmalar: `filled`, `empty`, `eq`, `ne`, `gt`, `gte`, `lt`, `lte`. Sağ taraf `other` (başka alan) ya da `value` (sabit; tarihte
`today`) olur. Boş alan kontrolde karşılaştırılmaz. `set` değeri `$today`, `$me`, `$alan`, sabit ya da boş metindir.

**Modül ayarları.** `make:settings` şirket başına tek kayıtlık ayar ekranı üretir (tablo, sorgu, komut, izin, menü,
test) ve tanımını `builder/_settings.json` dosyasına yazar. Kaydedilene kadar varsayılanlar geçerlidir, bu yüzden zorunlu ayarın varsayılanı olmalıdır. İş kuralları
ayarı `application/settings.ts` içindeki `loadSettings` ile okur.

```
npm run atlas -- make:settings stock --label "Stok ayarları" \
  --fields "allowNegative:bool=Eksi stoğa izin ver,approvalLimit:money!~1000=Onay eşiği"
```

**Tek parça üreticiler.** Builder ile üretilmiş modüle parça ekler:

| Komut | Üretir |
| --- | --- |
| `make:command <modül> <ad> [--fields] [--permission kaynak.eylem \| --public]` | sözleşme, işleyici, test |
| `make:query <modül> <ad> [...]` | aynı, sorgu için |
| `make:event <modül> <ad> --fields "..." [--realtime]` | `contracts/events/<ad>.v1.ts`, şema testi, manifest kaydı |
| `make:migration <modül> <ad>` | sıradaki numaralı boş migration |
| `make:permission <modül> kaynak.eylem --label "..."` | manifest ve `registration/permissions.ts` |

Builder iş kuralı üretmez: `make:command` ve `make:query` işleyicisinde `IS_KURALI_YAZILMADI`
yer tutucusu bilerek derlenmez. Kuralı yazıp satırı silene kadar `npm run typecheck` hata verir.

**İş modülleri builder kalıbında kalır.** contacts, product, sales, stock, purchase, finance ve accounting
`// atlas:` işaretçilerini taşır; `make:*` komutları hepsinde çalışır. Rotalarda `p()` izin adını tam alır
(`p('sales.order.read')`), çalışma alanı `workspace.controller.ts` içindedir. Yeni iş modülünü
`packages/cli/tests/builder-ready.test.ts` ve `apps/server/tests/module-builder-modules.e2e.test.ts` listelerine ekleyin.

**Doğrulama.** `npm run atlas -- module:validate [modül] [--strict] [--json]` Mimari Kitapçık 5.7
kontrol listesini çalıştırır: manifest şeması, entry, tablo öneki, ad alanları, contracts dışı ve
bildirilmemiş import, işleyici izinleri, şirket kapsamlı tablolarda `company_id` ve indeks. CI'da
`--strict` ile çalışır.

## Dil desteği

Kaynak dil Türkçedir, İngilizce hazır gelir (ADR-0064). Anahtar Türkçe metnin kendisidir; çeviriler `packages/ui/i18n/<dil>.json` (ortak) ve
`addons/<modül>/i18n/<dil>.json` dosyalarındadır.

- **Şablon:** Türkçe yazılır, ek işaret gerekmez. Çevrilmeyecek bölüm: `translate="no"`.
- **TypeScript:** `__('{n} kayıt silindi', { n })`; modül düzeyindeki etiket tablosu `translated({ … })`; veritabanına yazılan metin
  `sourceText('…')`, ekranda gösterilirken `translateStored(…)`. `npm run atlas -- i18n:mark <dosya>` bunları kendisi yazar.
- **Metin ekledikten sonra:** `npm run i18n:sync`, boş çevirileri doldurun, `npm run i18n:check`.
- **Yeni dil:** `npm run i18n:sync -- --locale de` dosyaları açar; dil ayarlarda hemen görünür, çevrilmemiş metin Türkçe kalır.
- **Üretilen modül:** Modül Oluşturucu aynı yapıyı yazar; çeviriler modül sayfasındaki "Çeviriler" ekranından girilir.
- **Sayı ve tarih:** `Number(v).toLocaleString(numberLocale(), …)`, `amountText('1234.5')`, `decimalText('12.50')`, `dateText('2026-12-31')`, `dateTimeText(at)`. Kullanıcının
  biçimiyle yazılır (ADR-0065); veritabanına ve aktarım dosyasına yazılan değerde kullanılmaz.

Kullanıcı dilini, sayı ve tarih biçimini, temasını ve listelerdeki satır sayısını hesap menüsündeki "Ayarlarım" sayfasından seçer. Dil seçilmemişse `ATLAS_DEFAULT_LOCALE` (tr) geçerlidir; JSON API `Accept-Language` başlığına bakar.

## Yerelde çalıştırma

```sh
npm run env:key                                   # apps/server/.env dosyasını oluşturur, APP_KEY'i üretir (varsa değiştirmez)
# İlk kurulum: base modülünü kurar, ilk şirketi ve sistem yöneticisini oluşturur.
# Parola gizli girilir ve iki kez sorulur. Komut tek satırdır; Windows cmd'de de aynen çalışır.
node apps/server/bin/console.ts setup --company-code ACME --company-name "Acme Ticaret A.Ş." --admin-name "Ad Soyad" --admin-email yonetici@ornek.com
node apps/server/bin/console.ts modules:install example --enable
npm run dev                                       # http://localhost:3333
```

Olay, iş ve zamanlama işçileri geliştirmede HTTP süreci içinde, `npm start` ile ayrı bir worker sürecinde
çalışır (ADR-0056). `ATLAS_EMBEDDED_WORKER=true` hep tek süreç kullanır; `false` ise worker'ı
`node apps/server/bin/worker.ts` ile siz çalıştırırsınız. Operatör komutları:

```sh
node apps/server/bin/console.ts outbox:status               # bekleyen / dead-letter sayıları
node apps/server/bin/console.ts outbox:dead-letter          # dead-letter listesi
node apps/server/bin/console.ts outbox:retry <olay-id>      # olayı yeniden kuyruğa al
node apps/server/bin/console.ts outbox:purge                # saklama süresi dolan olay/inbox kayıtlarını sil
node apps/server/bin/console.ts audit:verify                # audit hash zincirini doğrula
node apps/server/bin/console.ts key:generate                # alan şifreleme anahtarı üret (key:rotate ile sırları yeniden şifrele; şifreli tablo kolonları açılışta kendiliğinden yenilenir)
printf '%s' "$DEGER" | node apps/server/bin/console.ts secret:set edocument.api-key --company c1
node apps/server/bin/console.ts queue:status                # iş kuyruğu durumu (queue:retry <id>, queue:run)
node apps/server/bin/console.ts schedule:list               # zamanlanmış işler (schedule:run [ad])
node apps/server/bin/console.ts ops:health                  # ayrıntılı sağlık raporu + metrikler
node apps/server/bin/console.ts db:backup                   # veritabanı ve yüklenen dosyaların tam yedeği (var/backups)
node apps/server/bin/console.ts db:restore <yedek>          # yedek dizini ya da .db; uygulama durmuşken geri yükle (önce güvenlik yedeği alır)
```

### Canlı kullanım

- **Reverse proxy:** HTTPS'i nginx, Caddy ya da IIS karşılıyorsa `TRUST_PROXY` proxy'nin adresi olmalıdır (aynı makinede
  `loopback`). Tanımlı değilse bütün kullanıcılar proxy'nin adresinden geliyor görünür: istek ve giriş sınırlarını paylaşırlar,
  denetim kaydına yanlış adres yazılır. Yalnızca proxy'nin adresini yazın; güvenilen adres kullanıcı adresini belirleyebilir.

  ```nginx
  location / {
    proxy_pass http://127.0.0.1:3333;
    proxy_http_version 1.1;
    proxy_buffering off;                                   # canlı iletim (SSE)
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
  ```

  Tarayıcıya HTTP/2 ile hizmet verin (nginx'te HTTPS sunucusuna `http2 on;`): HTTP/1.1'de tarayıcı bir adrese en çok 6 bağlantı açar.
  Canlı iletim bütün sekmelerde tek bağlantı kullanır, yine de sayfalar HTTP/2 ile daha hızlı açılır.

- **Yedek (ADR-0055):** veritabanı ve yüklenen dosyalar `ATLAS_BACKUP_DIR` altına yedeklenir. Günleri, saati ve saklama sayısı
  **Sistem yönetimi > Yedekleme** ekranından belirlenir (varsayılan her gece 02.00, son 14 yedek). Dizini başka bir diske verin. `.env` yedeğe girmez: `APP_KEY` ve `ATLAS_FIELD_KEYS` olmadan şifreli alanlar okunamaz, ayrıca saklayın.
- **Parola sıfırlama (ADR-0057):** `ATLAS_MAIL_TRANSPORT=smtp` ve doğru `APP_URL` ister; yoksa parolayı yönetici belirler.

Dayanıklılık ayarları:

- Yazma kilidi `ATLAS_DB_WRITE_LOCK_TIMEOUT_MS` (varsayılan 10 sn) içinde alınamazsa istek
  `503 WRITE_LOCK_TIMEOUT` ve `Retry-After` ile reddedilir. Kilidi
  `ATLAS_DB_SLOW_TRANSACTION_MS`'den (2 sn) uzun tutan transaction uyarı logu üretir.
- Teslim edilmiş olaylar `ATLAS_OUTBOX_RETENTION_DAYS` (7), inbox kayıtları
  `ATLAS_INBOX_RETENTION_DAYS` (30) gün sonra dispatcher tarafından saatlik silinir. Dead
  olaylar, onların inbox kayıtları ve her aggregate'in son olayı (seq sürekliliği) korunur.
- Giriş uçlarında IP başına dakikalık sıkı sınır (`AUTH_RATE_LIMIT_PER_MINUTE`, 10) ve
  hesap + IP bazlı kademeli kilit (`AUTH_ACCOUNT_FREE_ATTEMPTS` 5, `AUTH_IP_FREE_ATTEMPTS` 20;
  kilit 30 sn'den başlayıp her denemede ikiye katlanır, en fazla 15 dk).
- Dışarıya açık sayfalarda (web formu, ADR-0042) IP başına dakikalık gönderim sınırı
  (`PUBLIC_LINK_RATE_LIMIT_PER_MINUTE`, 5).

## Bildirimler ve canlı iletim

Modüllerin gönderdiği bildirimler üst çubuktaki zilde listelenir; satıra tıklamak bildirimi okundu
yapar ve kayda götürür. Kullanıcı tür bazında uygulama içi ve e-posta kanalını
`/account/notifications` sayfasından kapatabilir; zorunlu bildirimler (onay talepleri) her zaman gider.

- **Canlı iletim (PDF 14.5):** `@adonisjs/transmit` (SSE). HTTP sürecindeki relay, commit edilmiş
  bildirimleri ve manifest'te `realtime: true` işaretli olayları veritabanından okuyup yayımlar;
  olay ayrı worker sürecinde üretilse de tarayıcıya ulaşır. Kanallar
  `company/{şirket}/users/{kullanıcı}/notifications` ve `company/{şirket}/{modül}` biçimindedir;
  abonelik deny-by-default, akış kimliği oturuma bağlıdır. Olay kanalı veri taşımaz: sayfa
  `ui::components/realtime` ile Turbo refresh yapar, yani yetki ve şirket kapsamı normal route'ta
  yeniden denetlenir.
- **E-posta:** `ATLAS_MAIL_TRANSPORT=log|smtp`. Gönderim kuyruktan yapılır (bildirim `core.notification-email`, kayıt yazışması `core.send-correspondence`);
  bildirim bu arada uygulamada okunduysa veya kullanıcı pasife alındıysa e-posta gitmez.
- **Belge PDF'i:** modül `ctx.documents.pdf` ile A4 dosya üretir, `ctx.correspondence.send` ile kayıttan ekli e-posta yollar (ADR-0041).

## API token ve JSON API

Kullanıcı aktif şirket için kendi anahtarını hesap menüsündeki **API anahtarları** sayfasından üretir
(değer yalnızca bir kez gösterilir) ve iptal eder. Anahtar 256 bit rastgeledir, yalnızca SHA-256
özeti saklanır, tek şirkete bağlıdır ve son kullanma tarihi zorunludur (1-730 gün). Etkin yetki =
kullanıcının o şirketteki rol izinleri ∩ anahtarın kapsamı; rolden kalkan izin anahtardan da kalkar.

```sh
curl -H "Authorization: Bearer atl_…" http://localhost:3333/api/v1/me
curl -X POST -H "Authorization: Bearer atl_…" -H "Content-Type: application/json" \
  -d '{"limit":10}' http://localhost:3333/api/v1/queries/example.list-notes.v1
curl -X POST -H "Authorization: Bearer atl_…" -H "Content-Type: application/json" \
  -H "Idempotency-Key: siparis-0001" -d '{"title":"Not"}' http://localhost:3333/api/v1/commands/example.create-note.v1
```

`/api/*` yalnızca Bearer token kabul eder (oturum çerezi geçmez, CSRF yüzeyi yoktur). Her çağrı
modülün yayımladığı sözleşmeye gider ve bus hattından geçer (doğrulama 422, yetki 403 + audit);
public işaretli handler'lar API'den çağrılamaz. Operatör komutları:

```sh
node apps/server/bin/console.ts token:create yonetici@ornek.com --company <id> --name "e-Fatura" --abilities base.company.read --days 90
node apps/server/bin/console.ts token:list [e-posta]
node apps/server/bin/console.ts token:revoke <token-id>
```

Giriş ana sayfadaki e-posta ve parola formuyla yapılır. Kullanıcı, şirket, rol ve
izinler Base modülündedir (Sistem yönetimi); parola özeti (Argon2id) Core'un
`core_credentials` tablosunda durur ve hiçbir modül onu okuyamaz. Roller şirket
bazındadır: aynı kullanıcı iki şirkette farklı izinlerle çalışır, hesap menüsünden şirket
değiştirir. Sistem yöneticisi rolü sonradan kurulan modüllerin izinlerine de sahiptir;
son sistem yöneticisi pasife alınamaz.

```sh
node apps/server/bin/console.ts user:password yonetici@ornek.com   # parola sıfırla (açık oturumlar kapanır)
```

`.env` içinde `ATLAS_DEV_LOGIN=true` iken ana sayfada ayrıca "Geliştirici olarak giriş
yap" düğmesi çıkar: tüm kayıtlı izinlere sahip, bütün şirketlere üye bir geliştirici
oturumu açar. Üretimde bu seçenek açıksa uygulama başlamaz.

## Dağıtım modeli

Her müşteri kendi sunucusunda ayrı bir Atlas kurulumu çalıştırır: kendi veritabanı dosyası,
yedekleri, `.env` sırları ve modül seti (ADR-0013). Bir kurulumda birden çok şirket olabilir
(ADR-0002). Müşterilerin merkezi bir sistemde ayrı oturum açtığı barındırılan model sonraki fazdır.

## Yapı

```
apps/server        composition root (L5): bin/ · config/ · start/
                   http/ (AdonisJS adaptörü: provider, middleware, hata eşleme) · resources/ (Edge sayfaları)
core/              Core Platform — iş kuralı içermez
  kernel/          L1 Foundation          (@atlas/core-kernel)
  data/            L2 Data Infrastructure (@atlas/core-data)
  messaging/       L3 command/query bus, olay kaydı, outbox dispatcher, inbox (@atlas/core-messaging)
  security/        L3 authn, authz, company context, audit (@atlas/core-security)
  services/        L3 queue, scheduler, cache, storage, numbering, i18n (@atlas/core-services)
  observability/   L3 metrik, sağlık kontrolleri (@atlas/core-observability)
  runtime/         L4 discovery, manifest, registry, resolver, lifecycle (@atlas/core-runtime)
packages/
  kernel/          L0 Shared Kernel (@atlas/kernel)
  sdk/             Module SDK (@atlas/sdk)
  ui/              Edge partial kayıt defteri (@atlas/ui)
  cli/             atlas CLI + templates/ (@atlas/cli)
  testing/         test harness: otomatik tenancy testi (@atlas/testing)
addons/            iş modülleri (crm, assets, hr, project, helpdesk, manufacturing, maintenance, quality, payroll, fleet, logistics ve pos builder ile üretildi: docs/builder-eksikleri.md)
docs/adr/          mimari karar kayıtları
tools/             dependency-cruiser kuralları ve doğrulama fixture'ları
var/               çalışma verisi (git dışı)
```

## Mimari kurallar

Ayrıntılar: [`tools/dependency-cruiser/rules.cjs`](tools/dependency-cruiser/rules.cjs).

- `addons/*` yalnızca `@atlas/sdk` ve `@atlas/kernel` import eder; `core/` asla.
- `core/` `addons/` ve `apps/` klasörlerini bilmez.
- Core katmanlarında alt katman üst katmanı import edemez (L0 → L5).
- Modüller arası import yalnızca `contracts/` üzerinden ve yalnızca `infrastructure/adapters/` içinden.
- `domain/` yalnızca `@atlas/kernel` kullanır.
- Başka modülün contracts'ını import eden modül, onu `module.json` bağımlılıklarında bildirir.
- Migration'larda SQLite'a özgü yapılar (AUTOINCREMENT, REAL, JSON1, GLOB, `INSERT OR …`) reddedilir (PDF 7.3).
- Para ve miktar `Money` / `Quantity` ile tutulur; float yasaktır.

Mimari ihlali olan PR birleştirilemez (CI: `arch:check`).

## Veri erişimi (Lucid, ADR-0001)

- Modüller Lucid modellerini `@atlas/sdk` üzerinden `BaseModel` + `defineModel()` ile tanımlar
  (dekoratör yok) ve `ctx.data.model(Model)` ile modül kapsamına bağlar. Bağlı model:
  company_id'yi bağlamdan atar ve her sorguya filtre ekler, yazmayı yalnızca aktif Unit of Work
  içinde kabul eder, `version` kolonu varsa güncellemeyi optimistic concurrency ile yapar.
- Basit tablolar için `ctx.data.table()` (eşitlik filtreli kapsamlı tablo) de kullanılabilir.
- Migration'lar `.sql` dosyası ya da `defineMigration()` döndüren `.ts` dosyasıdır. Builder'a
  yalnızca tablo işlemleri açılır, tablo adları modül önekiyle ve üretilen SQL taşınabilirlik
  kurallarıyla denetlenir.
- Veri katmanı asenkrondur; unutulan `await` lint'te (`no-floating-promises`) hata verir.
