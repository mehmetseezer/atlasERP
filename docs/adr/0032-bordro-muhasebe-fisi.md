# ADR-0032: Bordro muhasebe fişi

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 17 (Genel muhasebe) iş kuralları 4–7, Modül Kitapçığı 23 (Bordro) iş kuralı 10

## Bağlam

Kitapçık bordro fişini tek satırda verir: 770/760/730 borç; 335, 360, 361 ve gerekirse 368 alacak. Şunları açık bırakır: gider hesabının
masraf merkezinden nasıl bulunacağı, avans ve icra gibi kesintilerin hesabı, SGK teşvikinin kaydı ve geri alınan bordronun ters fişinin tarihi.

## Karar

- **Fiş finans belgeleriyle aynı yoldan oluşur.** Muhasebe `payroll.payroll-posted.v1` ve `payroll.payroll-reversed.v1` olaylarını dinler.
  Hesap kuralı, "eşlenemeyen olaylar" ve yeniden işleme ortaktır. `payroll`, accounting için isteğe bağlı bağımlılıktır.
- **Dönem başına tek fiş, ayın son günü.** Gider satırları masraf merkezi bazında, borç hesapları (335, 360, 361…) toplam olarak yazılır.
  Fişte kişi bilgisi yoktur.
- **Gider hesabı masraf merkezinin türünden gelir:** yönetim 770, satış 760, üretim 730, hizmet 740; 7/B'de hepsi 791. Kurala masraf merkezi
  koşulu eklenebilir (ör. montaj hattı 720). Departmandaki kod muhasebedeki masraf merkezinin koduyla aynı olmalıdır; tanımsız ya da pasif kod
  tahmin edilmez, olay eşlenemez. Kodu boş departmanın gideri 770'tir.
- **Kesintinin karşılığı olayda taşınır.** Avans 196; icra, nafaka, BES, sendika, sigorta ve diğer kesintiler 369; personelden alacak 135.
  Kesinti türündeki serbest metin "Muhasebe rolü" bunun için seçim listesine çevrildi.
- **SGK teşviki** 361'den düşülür ve 602'ye gelir yazılır; gider teşviksiz tutardır.
- **Ters fiş asıl fişin ayına yazılır.** Yeniden kesinleşen bordro yine ayın son gününe yazıldığı için iki ay arasında fark kalmaz. İptal,
  kendinden önceki son kesinleşmenin fişini ters kaydeder.
- **Dönem kilidi bordroda da geçerlidir.** `payroll.can-post-on-date` noktası, kilitli aya kesinleştirmeyi ve geri almayı engeller.

## Sonuçlar

- Bu sürümden önce kesinleşmiş bordronun fişi kendiliğinden oluşmaz; dönem geri alınıp yeniden kesinleştirilir ya da fiş elle girilir.
- Net ücret ödemesi finansın banka çıkış fişidir. Ödeme talebiyle ödenen net ücretin karşı hesabı ADR-0039 ile 335 oldu; elle
  açılan çıkış fişinin karşı hesap kuralını kitapçık gereği şirket tanımlar.
- Kıdem, ihbar ve izin ücreti (`payroll.termination-calculated.v1`) bu kararda fiş üretmez; sonradan ADR-0034 ile eklendi.
- Vadesi geçen vergi ve primin 368'e aktarımı elle yapılır.

## Değerlendirilen alternatifler

- **Personel başına fiş ya da satır:** ücret bilgisi muhasebe kullanıcılarına açılırdı.
- **Teşviki giderden düşmek:** teşvik tutarı gelir tablosunda görünmezdi; isteyen şirket "SGK teşviki" kuralını gider hesabına çevirebilir.
- **Tanımsız masraf merkezini 770'e yazmak:** üretim gideri fark edilmeden yönetim giderine karışırdı.
