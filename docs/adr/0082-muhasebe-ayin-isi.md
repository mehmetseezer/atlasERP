# ADR-0082: Muhasebe ayın işini söyler; ay kapanışı, mutabakat, vergi takvimi ve açılış aktarma

- **Durum:** Öneri
- **Tarih:** 2027-01-02
- **Kaynak:** Modül Kitapçığı 17 (accounting), ADR-0081 (finansta aynı kalıp), ürün sahibinin isteği (modüllerin gerçek işi yürütmesi)

## Bağlam

Fiş üretimi, dönem kilidi, KDV mahsubu ve yıl sonu doğru çalışıyordu, ama muhasebecinin ayı ekranda yoktu. Ayın kapanmaya hazır olup olmadığı
finans, bordro, demirbaş ve muhasebenin ayrı sayfalarına bakılarak anlaşılıyordu. Defterin finansla tuttuğu hiçbir yerde görünmüyordu. Beyannamelerin son günü
sistemde yoktu. Başka programdan geçen şirket açılış fişini satır satır elle giriyordu.

## Karar

- **Ay kapanışı saklanmaz, bulunur.** `GetPeriodClose` her okumada adımları kaynağından sorar (`ports/close-sources.ts`; finans `GetMonthEndStatus` sözleşmesini
  verir). Her adım işin yapılacağı sayfaya bağlanır. Liste kilidi engellemez; muhasebeci gerekçesini bilerek kilitleyebilir.
- **Tam kilit boş ayları da alır.** Yıl ortasında başlayan şirkette fişi olmayan önceki aylar birlikte kilitlenir; yevmiye madde numaraları kesinleşebilir.
- **Mutabakat iki bakiyeyi yan yana koyar.** Cari, kasa ve banka hesapları finansın `GetControlBalances` sorgusuyla karşılaştırılır. Farkın altında yalnızca finans
  dışından gelen fişler gösterilir, çünkü farkı onlar doğurur. Kendiliğinden düzeltme fişi yazılmaz.
- **Vergi takvimi kuraldan üretilir** (`domain/tax-calendar.ts`). `accounting_tax_filings` yalnızca dokunulan dönemin satırını tutar. KDV 1 ayın 28'i, KDV 2
  25'i, muhtasar 26'sı; geçici vergi 17 Mayıs, Ağustos, Kasım ve Şubat; kurumlar 30 Nisan, gelir 31 Mart; e-Defter beratı aylık ya da üç aylık. Hafta sonu ve tatil
  izleyen iş gününe kayar. Gelir İdaresi'nin uzatması elle yazılır.
- **Takvim ayarla başlar.** Mükellefiyet ve ilk ay girilmeden hiçbir beyanname gecikmiş görünmez.
- **Geçici vergi ön hesabı** yıl başından kâr, elle yazılan ilave, indirim, geçmiş yıl zararı ve kesilen vergilerden çıkar; verilmiş önceki dönemlerin beyanı düşülür.
- **Açılış aktarma tek adımda taslak üretir.** Yapıştırılan tablo ya da CSV okunur, üst hesap ve toplam satırı atlanır, cari ad ya da kodla eşlenir. Eşlenemeyen satır
  varsa fiş oluşmaz. Kesinleştirme ayrı ve elle yapılır.
- **Sabah işi** (`accounting.reminders`) ayarlardaki sorumluya yaklaşan ve dün geçen beyannameyi, son bir günde fişi oluşmayan işlemi bildirir.
- **Ba/Bs yapılmadı.** Formlar Eylül 2024 döneminden itibaren kaldırıldı (VUK Genel Tebliği 565).

## Sonuçlar

- Beyanname Gelir İdaresi'ne gönderilmez; verildiği elle kaydedilir.
- Asgari kurumlar vergisi, indirimli oran ve şahıs işletmesinin yıllık vergisi hesaplanmaz.
- Stok mutabakata girmez; mal alışını fatura, çıkışı stok yazdığı için iki bakiye ay içinde doğal olarak ayrışır (ADR-0034, ADR-0071).
- Açılışta finansın açık faturaları ve kasa bakiyesi ayrıca girilir; onların olayları kapsam dışı bırakılır.
- Dövizli hesabın ve masraf merkezi isteyen hesabın açılışı aktarımdan sonra elle eklenir.

## Değerlendirilen alternatifler

- **Kapanış adımlarını işaretlenen onay kutuları yapmak:** işaret ile gerçek durum ayrışırdı.
- **Eksik iş varken kilidi engellemek:** ters bakiye ya da çalışansız ay gibi meşru durumlarda ay kapanamazdı.
- **Beyannameleri yıl başında satır olarak açmak:** mükellefiyet ya da sıklık değişince satırların onarılması gerekirdi.
