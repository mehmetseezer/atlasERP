# ADR-0081: Finans günün işini söyler; tahsilat takibi, ödenecekler, ödemesi durdurulan fatura ve düzenli ödemeler

- **Durum:** Öneri
- **Tarih:** 2027-01-02
- **Kaynak:** Modül Kitapçığı 16 (finance), ADR-0070 ve ADR-0072 (satış ve satın almada aynı kalıp), ürün sahibinin isteği (modüllerin gerçek işi yürütmesi)

## Bağlam

Fatura, kapatma, çek, banka ve kur kuralları doğru çalışıyordu, ama finansçının günü ekranda yoktu. Geciken alacak bir toplamdı: kimin arandığı, ne söz
verdiği, sözün tutulup tutulmadığı yazılamıyordu. Ödenecek para dört ayrı sayfadaydı (fatura, ödeme talebi, çek, kira ve vergi hiçbir yerde). Eksik gelen
malın faturası ödeme önerisine giriyordu. Çalışma alanı sayaçlardan oluşuyordu.

## Karar

- **Tahsilat durumu saklanmaz, bulunur.** Saklanan tek şey görüşmedir (`finance_collection_notes`). Durum son görüşmeden ve görüşmeden sonra **kaydedilen**
  paradan her okumada çıkar: söz tutulmadı, aranacak, hiç görüşülmedi, itiraz, söz verdi, yanıt bekleniyor. İptal edilen tahsilat ve karşılıksız çek
  sayılmaz. Faturaya bağlanmamış parası gecikmiş borcunu karşılayan müşteri aranmaz; parası faturaya bağlanır.
- **Cari sayfası merkezdir** (`finance.partner` kaydı): bakiye, risk ve limit, ödeme alışkanlığı, sıradaki iş, görüşmeler, hatırlatma e-postası, açık kalem
  başına "Tahsilat al" ya da "Ödeme yap", ekstre. Yazışma ve ekler kayıt panelindedir (ADR-0024).
- **Ödenecekler tek listedir** (`GetPayables`): fatura, talep, verilen çek ve düzenli ödeme vade sırasıyla; her satırda o satıra kadar ödenince kalan para.
  Beklenen tahsilat bu hesaba katılmaz. Bakiye görme izni olmayana kalan para gösterilmez, görülemeyen tür adıyla söylenir.
- **Ödemeyi durdurmak durum değil, işarettir** (`hold_reason`). Fatura kesinleşmiş ve borç olarak kalır; öneriye girmez, otomatik kapanmaz, elle ödenemez,
  nakit akışta çıkış sayılmaz. Taslak öneride seçili fatura önce öneriden çıkarılır.
- **Düzenli ödeme fiş değil, plandır** (`finance_planned_payments`). Üç türü vardır: faturasız (vergi, SGK), faturası gelecek (kira, abonelik) ve kredi
  taksiti. Ödenince fiş yazılır ve plan sonraki güne geçer. Faturası gelecek planda, carinin o ay alış faturası varsa dönem atlanır; para iki kez sayılmaz.
  Kredi taksitinde anapara kredi hesabına virman, faiz ayrı çıkış fişidir.
- **Nakit akış sözü dikkate alır.** Söz verilmiş gecikmiş alacak söz gününe yazılır. Eldeki para hesabı (`cash-position.ts`) rapor, ödenecekler ve çalışma
  alanında aynıdır.
- **Sabah işi** (`finance.reminders`) tutulmayan sözü, arama günü gelen müşteriyi, vadesi dün geçen faturaları ve yaklaşan düzenli ödemeyi bir kez bildirir.
- **Yeni izinler:** `finance.collection.manage`, `finance.vendor-bill.hold`, `finance.planned-payment.manage`. "Finans uzmanı" rolü üçünü de alır.

## Sonuçlar

- Hatırlatma iletisi kullanıcı düzenleyip gönderince gider; kendiliğinden müşteriye e-posta gönderilmez.
- Söz TL tutardır; dövizli alacağı olan müşteride belge kuruyla karşılaştırılır.
- Faturası gelecek planın ayı carinin **herhangi bir** alış faturasıyla kapanır. Aynı cariden ayda birden çok düzenli hizmet alınıyorsa ikinci plan o ay görünmez.
- Kredi faizi ve vergisi elle yazılır; ödeme planı dosyası içe aktarılmaz.

## Değerlendirilen alternatifler

- **Tahsilat durumunu kolon olarak tutmak:** para geldiğinde, iptal edildiğinde ve gün döndüğünde güncellenmesi gerekirdi; kayması kolaydı.
- **Durdurulan faturaya `on_hold` durumu:** durumu okuyan satın alma, muhasebe ve raporları değiştirirdi; borç muhasebede durmaya devam eder.
- **Düzenli ödemeyi ileri tarihli taslak fiş olarak açmak:** tutarı değişen yüzlerce taslak bırakırdı.
