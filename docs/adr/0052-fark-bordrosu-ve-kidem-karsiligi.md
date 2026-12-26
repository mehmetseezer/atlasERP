# ADR-0052: Fark bordrosu ve kıdem tazminatı karşılığı

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 23 (Bordro); 5510 sayılı Kanun md. 80 ve 82, 4857 sayılı Kanun

## Bağlam

Toplu sözleşme ya da geç alınan zam kararı kesinleşmiş ayları da kapsar. Bu fark elle hesaplanıp ek ödeme olarak giriliyor, primi yanlış aya
yazılıyordu. Kıdem yükü raporda görünüyor, muhasebeye geçmiyordu.

## Karar

- **Fark ayrı belgedir, geçmiş bordro değişmez.** Belge, kesinleşmiş her ayın ücrete bağlı kalemlerini (ücret, fazla mesai, tatil çalışması)
  yeni ücretle oranlar; ödenmiş tutarı ve önceki farkları düşer.
- **Prim ait olduğu aya, vergi ödendiği aya yazılır.** Prim o ayın oranı ve tavanda kalan boşluğuyla bulunur. Gelir ve damga vergisi farkın
  ödendiği dönemde kesilir. Ek belge için dönemin "Fark bordrosu ek prim listesi" kullanılır.
- **Fark son kesinleşmiş ayı izleyen açık dönemde ödenir.** Onay, belgeyi o döneme bağlar. Dönem hesaplandıysa onay, ay farka girdiyse
  o ayın bordrosu geri alınamaz.
- **Yalnızca brüt ücretliler.** Asgari ve net ücretli ile ayrılan personel gerekçesiyle dışarıda bırakılır.
- **Kıdem karşılığı ay sonu yüküdür.** Yük, çıkış hesabıyla aynı kuralla ve tavanla bulunur; kıdem almadan ayrılma tahmini yüzdeyle düşülür.
  Kesinleşince yalnızca önceki karşılığa göre fark, masraf merkezi bazında yayımlanır (`payroll.severance-provision-posted.v1`).
- **Fiş:** artışta gider borç, 472 alacak; azalışta tersi. Hesap `payroll_severance_provision` rolünden değiştirilir.

## Sonuçlar

- Ödenen kıdem yine çıkış hesabıyla gidere yazılır; ayrılan personelin karşılığı izleyen karşılık belgesinde aynı giderden düşer.
- Karşılıkta iskonto (TMS 19) ve yan hak yoktur; bağımsız denetime tabi şirket aktüer hesabını elle kaydeder. Bir yıl içinde ödenecek kısmın
  372'ye aktarımı da elledir.
- Karşılık gideri vergi matrahından indirilmez; beyannamede elle eklenir.
- Ek belgede SGK teşviki hesaplanmaz.
- Artıştan sonraki aylar için yeni ücret tanımı ayrıca girilir.

## Değerlendirilen alternatifler

- **Geçmiş dönemleri geri alıp yeniden hesaplamak:** ödenmiş ücreti, verilmiş beyanı ve kapanmış muhasebe dönemini bozar.
- **Farkı değişken giriş olarak eklemek:** primi ödendiği ayın matrahına ve tavanına yazılırdı.
