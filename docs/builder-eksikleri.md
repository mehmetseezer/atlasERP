# Module builder: CRM ile sınama ve eksik listesi

`addons/crm`, Modül Kitapçığı Bölüm 19'dan yalnızca module builder ile üretildi; içinde elle yazılmış satır yoktur.
Tanımlar `addons/crm/builder/` altındadır ve `/_dev/builder` ekranından değiştirilebilir. Uçtan uca sınaması
`apps/server/tests/crm.e2e.test.ts` dosyasındadır.

**CRM bitmiş değildir.** Aşağıdaki liste bölümün builder ile kurulamayan parçalarıdır. Kitapçığın altı kabul
kriterinden hiçbiri henüz tam karşılanmaz: 2. ve 3. kriterin ilk yarısı çalışır (aday cariye ve fırsata dönüşür,
kazanılan teklif fırsatı kazandırır); kalanlar listededir.

## Builder ile kurulanlar

Kaynak, kayıp nedeni, aşama ve kampanya; aday (cariye ve fırsata dönüştürme); fırsat (ürün satırları, tekliften kazanma ve
kaybetme, cari ekranında panel); aktivite (fırsat ekranında panel); dört rapor, CSV ve CRM panosu.

## Sınama sırasında builder'a eklenenler

| İhtiyaç | Çözüm |
| --- | --- |
| Kayıp ya da eleme nedeni olmadan kapatılamaz | Düğmede "Önce dolması gereken alan var" (`requireFields`) |
| Aday görüşme sırasında da düzenlenir | Durumda "Düzenlenebilir" (`editable`) |
| Var olan cariye bağlanan aday yeni cari açmaz | Düğmede "Alan doluysa yeni kayıt açma" (`call.once`) |
| Cari rolleri gibi tek değerli listeler | Virgülle ayrılmış sabit değer |
| Satırsız kayıttan satırlı belge açma | Satırlar boş gider, belgede doldurulur |
| Aynı modülün ekranına panel | Kendi modülünün panel yuvaları da seçilir |
| Hedef komutun hatası "Geçersiz girdi" diye görünüyordu | Hata, değerin geldiği alanın adıyla söylenir ("Vergi no: zorunlu") |

## Builder'ın yapamadıkları

Başka modüllerde de gerekecek olanlar; builder'a eklenmeye adaydır.

| Eksik | CRM'deki karşılığı |
| --- | --- |
| Kendi olayını yayımlama ve sözleşmesini dışa açma | `crm.lead-created.v1`, `crm.opportunity-won.v1` ve diğerleri |
| Etkinlik akışını ekranda gösterme | Olayla yapılamayan geçiş not olarak kaydedilir ama kullanıcı bunu ekranda görmez |
| Kayıt görünürlüğü kuralı | "Kendi kayıtları", "ekibinin kayıtları" (kabul 6) |
| Kanban görünümü ve sürükleyerek durum ya da aşama değiştirme | Huni ekranı (kabul 4) |
| Şirketin tanımladığı aşamanın akışı yönetmesi | Aşamaya özgü zorunlu alanlar (kabul 4) |
| İki alanın çarpımını toplama | Ağırlıklı gelir: gelir × olasılık (kabul 5) |
| Aynı durumda kalan düğme | Bir fırsattan ikinci teklif (kabul 3) |
| Bağlı kayıttan alan kopyalama | Aşama seçilince olasılığın gelmesi |
| Varsayılan değer olarak oturumdaki kullanıcı | Sahip alanı |
| Bildirim ve zamanlı iş | Aktivite hatırlatması, kapanışı geçen fırsat |
| Takvim görünümü | Aktiviteler |
| Özel alan desteği | Aday, fırsat, aktivite, kampanya |

## Elle yazılması doğru olanlar

İş kuralıdır; builder'a eklenmesi hedeflenmez.

- Mükerrer aday ve cari taraması, birleştirme önerisi (kabul 1).
- Puanlama ve sıcak aday eşiği.
- Bütün açık teklifler kaybedilince fırsatın kaybedilmesi (kabul 3).
- Satışın kayıp nedenini CRM'in kayıp nedenine çevirme. Şimdilik nedeni boş fırsat "Teklif verildi" durumunda kalır.
- Dönüşüm oranı, satış tahmini ve kampanya getirisi hesapları.
- İlk onaylı siparişte potansiyel carinin müşteri olması (kabul 2).
- Web formu ve e-postadan aday alma, içe aktarma, ekipler ve hedefler.

## Diğer modüllerde gereken değişiklik

- `sales`: yalnızca müşteri rolündeki cariye teklif açıyor. Bu yüzden adaydan açılan cari iki rolü birden alır
  (potansiyel ve müşteri). Kitapçıktaki akış için satışın potansiyel cariye de teklif açabilmesi gerekir.
- `sales`: teklif olaylarında `opportunityRef` hep boş geliyor; eşleşme teklif kimliğiyle kuruldu.
- `base`: vergi dairesine bağlanabilmek için `GetTaxOffice` sorgusu eklendi.
