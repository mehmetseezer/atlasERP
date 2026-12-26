# ADR-0039: Modüller arası iade, ödeme ve gider bağları

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 13 (Stok) iş kuralı 9, 15 (Satın alma) iş kuralı 8, 16 (Finans) iş kuralı 8, 17 (Genel muhasebe), 20 (Akışlar), 23 (Bordro)

## Bağlam

Kitapçığa göre yapılan denetimde, tek tek doğru çalışan modüllerin aralarındaki bağda hatalar bulundu. Tedarikçiye iade müşteri sevki gibi
işleniyor ve satış maliyeti yazılıyordu. Kalitenin reddettiği mal karantinadan iade edilemiyordu. Bakımda kullanılan parça 151'de kalıyor,
ödenen net ücret 335'i kapatmıyordu.

## Karar

- **Tedarikçiye iade ayrı bir stok belgesidir.** `CreateDeliveryOrder`, `kind: return_out` ile iade emri açar. Çıkış
  `stock.return-shipped.v1` ile duyurulur; `delivery-done` yalnızca müşteri sevkidir.
- **İadenin iki başlangıcı da siparişe ulaşır.** İade satın almadan da, stoktaki kabul belgesinden de başlatılabilir. Stokta iptal edilen emir
  satın alma iadesini de iptal eder.
- **Karantinadaki mal iade edilebilir.** Kullanıcı iade formunda "Karantinadaki malı iade et" seçer.
- **Kabul emri yeniden açılabilir.** Emri stokta iptal edilmiş ya da hiç açılmamış siparişte kalan miktar için emir açılır.
- **Kapanan maliyet dönemi harekete kapalıdır.** Kapanışı yapılmış son ay ve öncesine tarihli stok hareketi reddedilir.
- **Bakım parçası giderdir.** Değerleme olayı kaynak türünü (`sourceType`) taşır; bakım iş emrinin çıkışı 770'e (7/B: 790) yazılır, üretim
  iş emrininki 151'de kalır.
- **Net ücret ödemesi 335'i kapatır.** `finance.cash-entry-posted.v1` ödemeyi isteyen modülü (`requestedBy`) taşır. Elle açılan çıkış fişi
  yine kendi kuralını bekler.
- **Sonradan eklenen hesap rolü** kurulu şirkette ilk gerektiğinde varsayılan kuralıyla yüklenir; şirketin kendi kuralı değişmez.
- **Fatura önce kendi belgesinin ödemesiyle kapanır.** Kaynağına (ör. kasa vardiyası) önceden ödeme alınmış fatura kesinleşince o ödemeyle eşleşir.
- **İptal edilen alış faturasının bekleyen edinimi yok sayılır.** Kartı açılmışsa kart silinmez, geçmişine uyarı yazılır.

## Sonuçlar

- Olaylara eklenen alanlar isteğe bağlıdır; eski olaylar okunmaya devam eder.
- Önceden oluşmuş fişler kendiliğinden düzelmez. Yanlış hesaba yazılmış bakım parçası ve tedarikçi iadesi için düzeltme fişi gerekir.
- `return_out` için `delivery-done` dinleyen bir eklenti artık `return-shipped` dinlemelidir.

## Değerlendirilen alternatifler

- **İadeyi `delivery-done` içinde kaynak türüyle ayırmak:** her dinleyicinin aynı ayrımı tekrarlaması gerekirdi.
- **Bakımın kendi değerleme olayını yayımlaması:** aynı stok çıkışı iki olayla muhasebeye ulaşırdı.
