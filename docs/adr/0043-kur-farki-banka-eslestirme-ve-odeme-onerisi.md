# ADR-0043: Kur farkı, banka eşleştirme, ödeme önerisi ve mutabakat

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 16 (Finans) iş kuralı 8, 9, 12; kabul 5, 9; "Sürüm aşamaları · v1.1"

## Bağlam

Kapatmada kur farkı hesaplanıyor ama cariye ve deftere yazılmıyordu; ekstre, ödeme listesi ve mutabakat elle yürüyordu. Kitapçık
bunların sonucunu verir, kayıt biçimini açık bırakır.

## Karar

- **Kur farkı kapatmayla aynı işlemde yazılır.** Cari hareketine TL tutarlı `fx_difference` satırı düşer, muhasebede 646 ya da 656'ya gider.
  Kapatma geri alınırsa ters satır yazılır; dönem kapalıysa bugünün tarihi kullanılır.
- **Kur farkı faturası kullanıcı işlemidir.** Rapordan taslak açılır, kesinleşince carideki kur farkı satırının yerini alır; açık kalem oluşturmaz.
  KDV'nin yuvarlanması yüzünden fatura farktan en çok 0,05 TL sapabilir.
- **Değerlemede cari farkı ertesi gün geri alınır, kasa ve banka farkı kalıcıdır.** Cari kapatılırken gerçek fark yeniden hesaplanır; nakitte
  böyle bir an yoktur. Yalnızca son değerleme iptal edilir. Portföydeki dövizli evrak kapsam dışıdır.
- **Ekstre satırı tek harekete bağlanır.** Öneri sırası Kitapçıktaki gibidir ve onaysız hiçbir kayıt oluşmaz. Kendi hesaplar arası satır virmana
  dönüşür. Aynı satır; tarih, tutar, referans, açıklama ve sıra ile tanınır, ikinci yüklemede atlanır. XLS ve PDF okunmaz.
- **Ödeme önerisi cari başına tek ödeme yazar.** Dosya pain.001.001.03 ya da CSV'dir; IBAN'ı eksik cari varsa dosya verilmez ve
  adı gösterilir. Dosyanın bankaya yüklenmesi kullanıcıya aittir.
- **Mutabakat mektubu tarihindeki bakiyeyi dondurur.** Yanıt (mutabık, mutabık değil) elle işlenir; e-posta kaydın Yazışma sekmesinden gider.
- **Serbest meslek makbuzu ve gider pusulası ayrı kayıt türü değil, alış tarafında fatura türüdür.** Cari, ödeme, KDV ve muhasebe akışı aynen çalışır.

## Sonuçlar

- Dövizli kapatması olan carinin TL bakiyesi artık sıfırlanır; önceki sürümde fark bakiyede kalıyordu.
- Birden çok faturayı tek satırda ödeyen havale önce tahsilat olarak yazılır, sonra eşleştirilir.
- Kur farkında otomatik taslak ayarı ve banka masrafını kuralla gider hesabına yazma sonraki dilimdedir.

## Değerlendirilen alternatifler

- **Kur farkını yalnızca muhasebede yazmak:** cari ekstre ile 120/320 ayrışırdı.
- **Değerlemenin tamamını geri almak:** banka hesabının TL karşılığı ay başında yanlış görünürdü.
- **Eşleşmeyi kesin sayıp kendiliğinden yazmak:** iş kuralı 12'ye aykırı.
