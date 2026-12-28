# edocument · e-Belge

## Amaç ve kapsam

Finans ve stok belgelerini Gelir İdaresi Başkanlığı'nın (GİB) elektronik belge düzenine uygun UBL-TR biçimine çevirir, özel entegratör üzerinden gönderir, gelen e-belgeleri alır ve durumlarını izler. Kapsam:

- e-Fatura: TEMELFATURA ve TICARIFATURA senaryoları; fatura tipleri SATIS, IADE, TEVKIFAT, ISTISNA, OZELMATRAH, IHRACKAYITLI; ticari faturada kabul/ret yanıtı (8 gün).
- e-Arşiv Fatura: e-Fatura mükellefi olmayan alıcılara; elektronik veya kâğıt teslim; günlük rapor entegratör tarafından.
- e-İrsaliye: sevk ve mal kabul; alıcı yanıtı (irsaliye yanıtı).
- e-Müstahsil Makbuzu ve e-Serbest Meslek Makbuzu (e-SMM).
- Mükellef sorgusu: alıcının e-Fatura/e-İrsaliye kayıtlı kullanıcı olup olmadığı ve posta kutusu etiketi (GB/PK) önbelleği.
- Gelen kutusu: gelen e-Fatura ve e-İrsaliye listesi, önizleme, kabul/ret, finance alış faturası taslağına ve stock mal kabule dönüştürme.
- Belge numaralandırma: seri (3 karakter) + yıl (4) + sıra (9) = 16 karakter; seri bazında ve belge türü bazında.
- Görsel şablon (XSLT): şirket logosu, imza alanı, banka bilgileri.
- Entegratör adaptörü: tek bir arayüz arkasında farklı özel entegratörler (`EDocumentProvider`); test ve canlı ortam ayrımı.

## Kapsam dışı

- Faturanın içeriği, vergi hesabı ve kaydı: `finance`. Sevk ve kabulün kendisi: `stock`.
- Mali mühür ve doğrudan GİB entegrasyonu: v1'de yalnızca özel entegratör üzerinden.
- e-Defter beratı: sonraki sürüm (accounting ile).
- e-Bilet, e-Döviz, e-Gider Pusulası (sonraki sürüm, aynı adaptörle).

## Bağımlılıklar

Zorunlu: `base`, `contacts`, `finance`. Opsiyonel: `stock`, `product` (gelen satırın ürün eşleşmesi). Komut verdiği: `finance` (`CreateVendorBillDraft`, gelen e-faturadan) ve `stock` (`CreateReceiptOrder`, gelen e-irsaliyeden). Dinlediği olaylar: `finance.invoice-posted.v1`, `finance.invoice-cancelled.v1`, `stock.delivery-done.v1`, `stock.return-shipped.v1`. Sağladığı genişleme noktaları: `finance.invoice-numbering`, `finance.can-cancel-invoice`, `finance.invoice-panel`, `stock.transfer-panel`.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`edocument_documents`** | Giden e-belge | `kind` (`efatura`, `earsiv`, `eirsaliye`, `emustahsil`, `esmm`), `profile` (`TEMELFATURA`, `TICARIFATURA`, `EARSIVFATURA`, `TEMELIRSALIYE` …), `invoice_type`, `source` (finance faturası veya stock transferi), `document_no` (16 karakter), `uuid` (ETTN), `receiver_vkn`, `receiver_alias`, `issue_date`, `status`, `status_detail`, `provider_ref`, `xml_file_id`, `pdf_file_id`, `sent_at`, `responded_at`, `response` (`accepted`, `rejected`), `response_reason`, `delivery_method` (`electronic`, `paper`), `retry_count` |
| `edocument_status_log` | Durum geçmişi | `document_id`, `at`, `status`, `code`, `message`, `raw_ref` |
| **`edocument_inbox`** | Gelen e-belge | `kind`, `uuid`, `document_no`, `sender_vkn`, `sender_name`, `issue_date`, `total`, `currency_code`, `profile`, `xml_file_id`, `status` (`new`, `accepted`, `rejected`, `converted`, `ignored`), `response_deadline`, `converted_to` |
| `edocument_series` | Seri | `kind`, `prefix` (3 karakter), `year`, `next_no`, `is_default`, `branch_id` |
| `edocument_taxpayers` | Mükellef önbelleği | `vkn`, `title`, `aliases` (GB/PK), `efatura_since`, `eirsaliye_since`, `checked_at` |
| `edocument_templates` | Görsel şablon | `kind`, `name`, `xslt_file_id`, `is_default` |
| `edocument_providers` | Entegratör ayarı | `provider_code`, `environment` (`test`, `live`), `credentials_ref` (gizli değer kasası anahtarı, değer tabloda tutulmaz), `sender_aliases`, `is_active` |

## Durum makinesi

Giden belge: `queued` → `sending` → `sent` (entegratör kabul etti) → `delivered` (alıcı posta kutusuna ulaştı) → ticari faturada `accepted` veya `rejected`. Hata yolları: `sending` → `failed` (geçici; yeniden deneme, üstel bekleme) veya `error` (kalıcı; şema/iş kuralı hatası, kullanıcı düzeltmesi gerekir). İptal: e-Arşiv'de `cancelled` (aynı gün ve süre kurallarına göre), e-Fatura'da iptal GİB portalında yapılır veya iade faturası düzenlenir; sistem `cancel_requested` durumunu tutar.

Gelen belge: `new` → `accepted` / `rejected` (ticari) → `converted` (taslak fatura veya kabul emri oluştu) · `ignored`.

## İş kuralları

1. `edocument_policy = skip` olan faturalar atlanır. Belge türü seçimi `finance.invoice-posted` olayında yapılır: alıcı e-Fatura kayıtlı kullanıcıysa (mükellef önbelleği, 24 saatten eskiyse yeniden sorgulanır) e-Fatura, değilse e-Arşiv. Şirket e-Fatura kullanıcısı değilse yalnızca e-Arşiv veya kâğıt.
2. Profil: alıcı kartında "ticari fatura" işaretliyse veya şirket varsayılanı TICARIFATURA ise ticari; aksi halde temel. İhracat faturası IHRACAT profili ve gümrük bilgileri ister.
3. Fatura tipi finance satırlarından türetilir: tevkifat kodu varsa TEVKIFAT, istisna kodu varsa ISTISNA, iade faturasıysa IADE (iade edilen faturanın numarası ve tarihi zorunlu).
4. Numara `finance.invoice-numbering` genişleme noktasıyla fatura kesinleşirken verilir; seri yılı fatura tarihinin yılıdır, sıra yıl başında 1'den başlar ve boşluksuz ilerler. Gönderilemeyen belge numarasını kaybetmez; düzeltilip aynı numarayla yeniden gönderilir.
5. UUID (ETTN) belge oluşturulurken bir kez üretilir ve değişmez.
6. UBL-TR doğrulaması (şema ve şematron) gönderim öncesi yerel olarak yapılır; hata varsa `error` durumuna geçer ve finance faturası panelinde gösterilir.
7. Gönderim Core outbox ile yapılır: geçici hatada üstel bekleme ile en fazla 10 deneme, sonra `failed` ve bildirim.
8. Durum sorgusu entegratörden periyodik iş (5 dakika) ile çekilir; webhook destekleyen entegratörde webhook tercih edilir.
9. Ticari faturaya gelen ret yanıtı finance'ta faturayı iptal etmez; kullanıcıya bildirim ve fatura panelinde uyarı verilir, iade/iptal kararını kullanıcı verir. Karar verilene kadar belge yapılacaklarda kalır (ADR-0067).
10. `finance.can-cancel-invoice`: e-Fatura'da `sent` veya sonrası durumdaki belge için "hayır, GİB portalından iptal veya iade faturası gerekir" döner; e-Arşiv'de iptal süresi içindeyse "evet" döner ve iptal entegratöre iletilir.
11. e-İrsaliye `stock.delivery-done` olayında oluşturulur (sevk irsaliyesi şirkette e-İrsaliye açıksa ve alıcı kayıtlıysa); araç plakası ve sürücü bilgisi transferden gelir, eksikse belge `error` olur.
12. Gelen e-Fatura dönüştürme: gönderici VKN ile cari bulunur (yoksa cari oluşturma önerisi), satırlar tedarikçi ürün kodu ve ürün adına göre ürünle eşleştirilir; eşleşmeyen satır açıklama olarak kalır. Satın alma siparişi referansı varsa taslak faturaya eklenir ve purchase eşleştirmesi bu referansla çalışır.
13. Gelen ticari faturada yanıt süresi (8 gün) çalışma alanında geri sayımla gösterilir; süre dolunca belge kabul edilmiş sayılır.
14. Entegratör kimlik bilgileri veritabanında düz metin tutulmaz; Core gizli değer kasasında saklanır.

## Ekranlar ve menü

Modül seçicide **e-Belge** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | e-Belge çalışma alanı (yapılacaklar: yanıt, düzeltme, ret kararı, gönderim ve kayda alma işleri aciliyet sırasıyla) | Çalışma alanı |
| Giden | Kesinleşecek faturalar | Liste |
| Kontrol | Dönem kontrolü | Rapor |
| Kurulum | Kurulum rehberi | Adımlar |
| Giden | e-Faturalar, e-Arşiv faturaları, e-İrsaliyeler, e-Müstahsil, e-SMM | Liste, Kayıt (önizleme, durum geçmişi, XML/PDF indir, yeniden gönder) |
| Gelen | Gelen e-Faturalar, Gelen e-İrsaliyeler | Liste, Kayıt (önizleme, kabul/ret, dönüştür) |
| Araçlar | Mükellef sorgula, Toplu yeniden gönder | Kayıt |
| Kurulum | Entegratör, Seriler, Şablonlar, Varsayılan profiller | Kayıt |

Fatura kaydında (finance) bağlam paneline "e-Belge" sekmesi, transfer kaydında (stock) "e-İrsaliye" sekmesi eklenir.

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Sorgu | `GetDocumentStatusBySource(source)` | Fatura ve transfer panelleri, portal |
| Sorgu | `IsEInvoiceUser(vkn)` | sales/finance cari formunda bilgi amaçlı |
| Komut | `ResendDocument(id)` | |
| Komut | `IssueRetailEArchive(receipt, lines, buyer?)` | pos; finance faturası olmadan perakende e-Arşiv (vardiya sonunda finance'a toplu fatura olarak yansır, çift belge oluşmaz: toplu fatura e-belgeye çevrilmez) |
| Olay | `edocument.document-sent.v1`, `edocument.document-delivered.v1` | kaynak, uuid, numara |
| Olay | `edocument.document-rejected.v1` | ticari fatura reddi, gerekçe |
| Olay | `edocument.document-failed.v1` | kalıcı hata |
| Olay | `edocument.inbox-received.v1` | gelen belge |
| Genişleme noktası | `finance.invoice-numbering`, `finance.can-cancel-invoice`, `finance.invoice-panel`, `stock.transfer-panel` (sağlar) | |
| Adaptör arayüzü | `EDocumentProvider` | `send`, `getStatus`, `cancel`, `listInbox`, `respond`, `queryTaxpayer`, `downloadPdf` |

## İzinler

`edocument.document.read|send|resend|cancel`, `edocument.inbox.read|respond|convert`, `edocument.taxpayer.query`, `edocument.settings.manage`, `edocument.provider.manage` (kimlik bilgileri; ayrı ve kısıtlı).

## Ayarlar

Şirket e-Fatura/e-Arşiv/e-İrsaliye kullanıcısı mı ve başlangıç tarihleri, varsayılan profil, seri eşlemesi (şube ve belge türü), e-Arşiv teslim yöntemi (e-posta, kâğıt), otomatik gönderim (kesinleştirmede hemen / toplu / elle), mükellef önbelleği süresi, durum sorgu aralığı, şablon.

## Raporlar

Gönderim özeti (tür, durum, gün), hatalı belgeler, yanıt bekleyen ve süresi dolan ticari faturalar, gelen belgeler ve dönüştürme oranı, seri kullanım raporu.

## Bildirimler

Belge kalıcı hataya düştü → faturayı kesinleştiren kullanıcı ve e-belge yöneticisi; ticari fatura reddedildi → satış temsilcisi ve finans; yeni gelen e-Fatura (günlük özet) → satın alma ve finans; yanıt süresinin dolmasına 2 gün kaldı → finans.

## Türkiye'ye özgü

Modülün tamamı Türkiye'ye özgüdür. 2026 itibarıyla e-Arşiv kapsamı genişlemiş, 2025 cirosu 10 milyon TL ve üzeri e-Fatura kullanıcıları için e-İrsaliye 1 Temmuz 2026'dan itibaren zorunlu hale gelmiştir; 1 Ocak 2027'den itibaren tüm faturaların elektronik olması beklenmektedir. Eşikler ve tarihler kod içinde sabit değildir; `base` parametre tablosunda tutulur ve mevzuat değiştikçe güncellenir.

## Özel alanlar

Yoktur. Belge içeriği kaynak belgeden gelir.

## Kabul kriterleri

1. e-Fatura kayıtlı alıcıya kesinleşen fatura e-Fatura, kayıtlı olmayan alıcıya e-Arşiv olarak kuyruğa girer.
2. Tevkifatlı satış faturası TEVKIFAT tipinde, doğru tevkifat kodu ve tutarıyla UBL'ye çevrilir; şema doğrulamasından geçer.
3. Numara `ABC2026000000001` biçimindedir; yıl değişince sıra 1'den başlar.
4. Entegratör geçici hata dönerse belge yeniden denenir; 10 denemeden sonra `failed` olur ve bildirim gider.
5. Gönderilmiş e-Fatura'nın finance'ta iptali engellenir ve iade faturası önerilir.
6. Gelen e-Fatura, bilinen tedarikçi ve eşleşen ürün kodlarıyla taslak alış faturasına dönüştürülür; sipariş referansı taslağa taşınır.
7. Entegratör parolası veritabanı dökümünde görünmez.

## Sürüm aşamaları

- **MVP:** e-Fatura (temel ve ticari) ve e-Arşiv gönderimi, durum izleme, numaralandırma, mükellef sorgusu, tek entegratör adaptörü, fatura paneli.
- **v1.1:** Gelen kutusu ve dönüştürme, ticari fatura yanıtı, e-İrsaliye (giden ve gelen), ikinci entegratör adaptörü.
- **Sonra:** e-Müstahsil, e-SMM, e-Defter berat, e-Gider Pusulası, doğrudan GİB entegrasyonu.

## Uygulama durumu

MVP ve v1.1 kapsamı (gerçek entegratör dışında) test entegratörüyle karşılanır. Kitapçıktan ayrılan ya da sonraya kalan noktalar:

- **Belge türü kesinleşme anında seçilir**, `finance.invoice-posted` olayında değil: numara serisi belge türüne bağlıdır ve numara kesinleşirken verilir. Transaction içinde ağ çağrısı yapılmadığı için mükellef durumu önbellekten okunur; alıcı hiç sorgulanmadıysa fatura kesinleşmez. Eskimiş bilgi göndermeden önce yeniden sorulur; tür değiştiyse belge `error` olur.
- **Eksik bilgi kesinleşmeden önce yakalanır:** VKN/TCKN, adres, istisna kodu ve tek belgeye sığmayan tip karışımı fatura panelinde listelenir ve kesinleştirmeyi durdurur.
- **e-Belgeye çevrilmeyen faturalar** finans serisinden numara alır, gerekçesi panelde yazar: mal ihracatı (301), DİİB (702), yatırım teşvik (308, 339), 555 kodu, stopajlı satış, satıcının 16 haneli numarası olmayan ya da vergisiz alışın iadesi.
- **Doğrulama:** GİB şeması (XSD) her belgeye göndermeden önce uygulanır. Şematron çalışma anında çalıştırılmaz; temel kuralları `domain/ubl.ts` içindedir.
- **XML modül tablosundadır** (`edocument_contents`), `xml_file_id` ile dosya deposunda değil: modüllerin Core dosya deposuna erişimi yoktur.
- **Gönderim** Core outbox yerine iş kuyruğuyla yapılır; bekleme süreleri modülündür (30 saniyeden 4 saate).
- **e-Arşiv iptal süresi** `edocument.earsiv-cancel-days` parametresidir (varsayılan 8 gün) ve düzenleme tarihinden sayılır.
- **Entegratör** olarak yalnızca `test` vardır; belge GİB'e iletilmez. Gerçek entegratör ayrı modüldür (aşağıda).
- **Sonraya kalanlar:** görsel şablon (XSLT), e-posta ile teslim, raporlar, bildirimlerin rol bazlı alıcıları, şube serisi, giden irsaliyeye gelen kısmi kabulün miktarları.
- **Perakende e-Arşiv** (`IssueRetailEArchive`, `CancelRetailEArchive`) perakende satış modülü için eklendi; karar ADR-0033'tedir.

### Gelen kutusu, e-İrsaliye ve çıktı

Karar ADR-0044'tedir.

- **Alma** 15 dakikada bir (`ATLAS_EDOCUMENT_INBOX_CRON`) ve "Şimdi al" düğmesiyle yapılır; aynı ETTN ikinci kez kaydedilmez. Okunamayan belge listeye girmez, gerekçesi gelen kutusu ekranında yazar.
- **Belgenin durumu ile yanıtı ayrıdır:** `status` yeni, dönüştürüldü ya da yok sayıldıdır; kabul ve ret `response`, iletilmesi `response_state` alanındadır. Kabul edilmiş belge böylece hâlâ dönüştürülebilir. XML `edocument_inbox_contents` tablosundadır.
- **Yanıt süresi** ticari faturada 8, irsaliyede 7 gündür (parametre) ve belgenin alındığı günden sayılır. Süre dolunca belge kabul edilmiş sayılır; iki gün kala seçilen kullanıcılara bildirilir.
- **Dönüştürme** fatura için taslak alış faturası, irsaliye için mal kabul emri açar ya da var olan kayda bağlar. Cari yoksa tedarikçi kartı açılır. Ürün seçimi tedarikçi başına hatırlanır (`edocument_item_matches`). Oluşan kayıt silinir ya da iptal edilirse belge yeniden dönüştürülebilir. Müşterinin iade faturası dönüştürülmez; finansta asıl satıştan iade açılır.
- **e-İrsaliye** sevk ve tedarikçiye iade tamamlanınca düzenlenir; carisiz çıkışta düzenlenmez. Plaka ve sürücü ya da taşıyıcı eksikse belge `error` olur, sevkin Taşıma bölümünde tamamlanıp yeniden gönderilir. Kullanıcı olmayan alıcının irsaliyesi GİB sanal alıcısına (3900892152) iletilir; içinde gerçek alıcı yazar. Taşıyıcının il ve ilçesi sistemde tutulmadığı için şemanın istediği alana "-" yazılır.
- **PDF ve önizleme** saklanan XML'den üretilir (ADR-0041). Karekod GİB'in belge görüntüsündeki alanları taşır; hukuken geçerli olan XML'dir.
- **Test entegratörünün gelen kutusunda** üç örnek belge vardır: temel fatura, ticari fatura ve irsaliye.

### İş akışı

Karar ADR-0067'dedir.

- **Çalışma alanı tek listedir.** İş türleri: `answer` yanıtla, `fix` düzelt, `cancel` iptali yeniden ilet, `decide` ret kararı, `send` elle gönder, `convert` kayda al. Süresi iki gün içinde dolan yanıt en üsttedir. Belge kaydında iş kalmayınca "Sıradaki iş" bir sonraki belgeyi açar.
- **Hatalı belge**, eksikleri güncel kayıtlardan yeniden hesaplar (`fixes`) ve her birinin düzeltileceği ekrana bağlantı verir.
- **Reddedilen belge** karar bekler. Ret e-Faturayı GİB'de iptal ettiği için fatura finansta portal bildirimi istenmeden iptal edilir; ya da belge gerekçesiyle kapatılır (`SettleRejection`).
- **Gelen belge** tek adımda kabul edilip kayda alınır (`ConvertInbox.accept`). Aynı numarayla elle girilmiş fatura varsa hazır seçilir; ikinci borç açılmaz.
- **E-posta:** entegratöre iletilmiş belgenin PDF'i kayıttan gönderilir, ileti Yazışma sekmesine düşer (`edocument.document.write-message`).
- **Kesinleşecek faturalar** taslakların hangi belgeye dönüşeceğini ve eksiğini gösterir (en yeni 100). **Dönem kontrolü** ayın toplamlarını, bitmemiş işlerini ve e-belgesiz faturalarını gösterir. **Kurulum rehberi** test entegratörü etkinken tamam sayılmaz.

### Entegratör eklemek ve değiştirmek

Entegratör, `edocument` koduna dokunmadan eklenen ayrı bir modüldür:

1. `npm run atlas -- module:new <id> --name "..."` ile modül açılır; `module.json` ve `package.json` bağımlılıklarına `edocument` eklenir.
2. `EDocumentProvider` uygulanır (`@atlas/addon-edocument/contracts`): gönderim, durum, iptal, mükellef sorgusu ve bağlantı sınaması. Gelen kutusu için `listInbox` ve `respond` isteğe bağlıdır; yoksa gelen belge alınmaz. İstenen bağlantı bilgileri `fields` ile bildirilir (metin, adres, şifre, seçim); ekran bunlardan kurulur.
3. `register` içinde katkı yapılır: `ctx.extensions.provide(EDocumentIntegrators, () => [provider])`.

Örnek: `apps/server/tests/fixtures/addons/demointegrator`. Kurallar:

- Ayarlar entegratör ve ortam (test, canlı) başına ayrı saklanır; başka entegratöre geçip geri dönünce yeniden girilmez. Yeni belgeler etkin bağlantıdan gider.
- Şifre alanları kasada `edocument.<entegratör>.<ortam>.<alan>` adıyla durur; ekranda ve denetim kaydında görünmez, boş bırakılırsa değişmez.
- Gönderilmiş belgenin durumu ve iptali, onu gönderen bağlantıdan sorulur; bu yüzden eski entegratörün modülü belgeleri sonuçlanana kadar kaldırılmaz. Kendiliğinden yenilenen deneme de aynı entegratöre gider, elle yeniden gönderim etkin olana.
- Etkin bağlantı değişince mükellef önbelleği geçersiz sayılır ve bütün cariler yeniden sorulur; sorgu bitene kadar fatura kesinleşmez.
