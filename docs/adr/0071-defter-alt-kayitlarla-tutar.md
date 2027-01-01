# ADR-0071: Defter alt kayıtlarla tutar: ödemenin karşılığı, avans, mal maliyeti fatura tutarı

- **Durum:** Öneri
- **Tarih:** 2026-12-31
- **Kaynak:** Tekliften bilançoya uçtan uca deneme (ürün sahibinin isteği); ADR-0034, ADR-0051, ADR-0069

## Bağlam

Demo şirketinin dört aylık defteri cari, kasa, banka ve stok kayıtlarıyla karşılaştırıldı. Mizan ve bilanço denkti, cariler tutuyordu; ama
bazı hesaplar gerçeği göstermiyordu:

- Kasa ve banka çıkışlarının tek karşı hesabı vardı. Vergi, SGK ve icra ödemesi gidere yazılıyor, 360, 361 ve 369 hiç kapanmıyordu.
- Ücret ve personel masrafı aynı fişle ödenince borç kapanmıyor, gider ikinci kez yazılıyordu.
- Personel avansı bordroda 196'dan kesiliyor, ödendiği hiçbir yerde yazılmıyordu; 196 alacak bakiye veriyordu.
- Navlun ve gümrük faturasını 157'ye yazmanın yolu ürün kategorisine kural eklemekti; unutulunca 157 alacak kalıyordu.
- Dövizli alışta mal sipariş kuruyla stoka, fatura kuruyla 153'e giriyordu. Tolerans içindeki fiyat farkı da stoka yansımıyordu.

## Karar

- **Fişte paranın karşılığı seçilir** (`purpose`): vergi, SGK, avans, banka masrafı, sermaye, kasa farkı ve diğerleri. Her birinin hesap rolü
  ve varsayılan hesabı vardır; şirket kuralını değiştirebilir. Seçilmezse genel karşı hesap kuralı eskisi gibi çalışır. Banka kuralı ve
  ekstre satırı da karşılık taşır, mağaza kasa farkı kendiliğinden 197 ya da 397'ye gider.
- **Ödeme olayı kapattığı borçları türüyle taşır** (`settles`). Birlikte ödenen ücret, avans ve masraf fişte ayrı satırdır.
- **Personel avansı finansta ödeme talebidir.** Ödenince 196'ya yazılır, bordro kesintisi kapatır.
- **Alış satırında "mal maliyetine dağıtılacak" masraf türü vardır** (`landed`); 157'ye yazılır.
- **Malın maliyeti faturadaki tutardır.** Tolerans içindeki fiyat farkı ve kur farkı fatura kesinleşince stok maliyetine yansır, iptalde geri
  alınır. Tolerans dışındaki fark yine karar bekler.
- **Demo testi mutabakatı denetler:** cari 120 ve 320 ile, stok 153 ile karşılaştırılır; açıklanamayan fark testi düşürür.

## Sonuçlar

- Seçimsiz eski fişler ve kurallar değişmez; kayıtlı fişler yeniden yazılmaz.
- Faturası gelmemiş mal stokta vardır, defterde yoktur (ADR-0034). Tedarikçi iadesinin maliyet farkı da elle yazılır.
- Fatura maldan önce kesinleşirse kabul sipariş fiyatıyla girer; bu fark kendiliğinden düzelmez.
- Üretim ücretleri (730) mamule dağıtılmaz, yıl sonunda 151'e taşınır; satılan mamule düşen payı elle ayrılır (ADR-0038).

## Değerlendirilen alternatifler

- **Fişte serbest hesap kodu:** finans muhasebe hesaplarını bilmek zorunda kalır, muhasebe kurulu değilken anlamsız olurdu.
- **Kur farkını 646/656'ya yazmak:** borcun ödenene kadarki farkı zaten oraya gider; malın bedeli fatura günündeki TL tutarıdır.
