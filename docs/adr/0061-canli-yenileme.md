# ADR-0061: Turbo: yerinde yenileme, paylaşılan bağlantı ve formlar

- **Durum:** Öneri
- **Tarih:** 2026-12-26

## Bağlam

Kitapçık 14.5'teki hat (Outbox → SSE → Turbo) çalışıyordu ama üç sorunu vardı:

- Her sekme kendi SSE bağlantısını açıyordu. HTTP/1.1'de tarayıcı bir adrese en çok 6 bağlantı açar; 6 sekmede uygulama kilitleniyordu.
- Olay gelince sayfa baştan çiziliyordu: liste en başa atlıyor, yazılan metin siliniyordu.
- Sayfa değil `#main-content` ve kenar menü kaydığı için Turbo'nun konum hatırlaması işlemiyordu.

## Karar

1. **Tek bağlantı.** SSE akışını SharedWorker tutar (`packages/ui/js/lib/realtime_hub.js`). SharedWorker yoksa Web Locks ile seçilen
   sekme tutar, öbürleri BroadcastChannel ile konuşur. İkisi de yoksa sekme kendi bağlantısını açar.
2. **Yerinde yenileme.** `<turbo-stream action="refresh">` yalnızca `#main-content` içindeki farkları uygular
   (`modules/page_refresh.js`). Karşılaştırmayı `@alpinejs/morph` yapar. Kaydedilmemiş form varken yenileme bekler.
3. **Konum.** `modules/scroll_memory.js` içeriğin ve kenar menünün yerini `sessionStorage`'da tutar.
4. **Formlar.** Bütün formlar Turbo ile gönderilir: başarıda 303, hatada 422. Kaydedip aynı sayfaya dönünce sayfa yerini korur ve
   geçmişe adım eklenmez. Yönlendirmeden sonuç sayfası çizen işlemin yanıtını `turbo_form_middleware` Turbo'nun göstereceği
   422'ye çevirir. `data-turbo="false"` yalnızca dosya indiren ve oturum açıp kapatan formlardadır
   (`apps/server/tests/turbo-forms.test.ts`).

Manifestte `realtime: true` olan her olayı en az bir ekran dinler, dinlenen her olay da yayımlanır; `realtime-screens.test.ts` ikisini eşler.

Hepsi ortak yerleşimdedir; Modül Oluşturucu'nun ürettiği sayfalar ek kod istemez. Satırlara sonradan öğe ekleyen
Alpine bileşeni `beforeRefresh()` ve `afterRefresh()` işlevleriyle uyum sağlar.

## Değerlendirilen seçenekler

- **Turbo'nun kendi morph yenilemesi:** Alpine'ın eklediği öğeleri (sütun menüleri, `x-for` satırları) ve açık menü durumunu siler;
  istek başarısız olursa çalışan sayfanın yerine hata sayfası koyar.
- **Kenar menüyü `data-turbo-permanent` yapmak:** Seçili sayfa ve modül sunucudan geldiği için eski sayfada kalırdı.

## Sonuçlar

- Davranış gerçek tarayıcıda sınanır (`apps/server/tests/turbo.browser.test.ts`). Testler bilgisayardaki Chrome ya da Edge'i
  kullanır; yoksa atlanır, CI'da atlanmaz.
- Canlı sunucuda HTTP/2 önerilir (README, Canlı kullanım).
