# 60 Günlük YDS Kampı (60 → 85+ YDS)

300 özgün akademik okuma parçası, cümle-cümle eşleştirmeli Türkçe çeviri, akıllı unutulan kelime tekrarı ve 12 resmi ÖSYM soru türünü kapsayan Mini-YDS denemeleriyle **tamamen statik, mobil uyumlu ve GitHub Pages destekli** YDS çalışma uygulaması.

## Özellikler

- **60 Günlük Kademeli Kamp (300 Parça):**
  - **Faz 1 (Gün 1–20 · 60→70 YDS):** Temel akademik zamanlar, edilgen çatı, çekirdek bağlaçlar ve yüksek frekanslı phrasal verb'ler.
  - **Faz 2 (Gün 21–40 · 70→78 YDS):** Kısaltmalar (*reduced relative / participle clauses*), ileri zıtlık/koşul yapıları, akademik *hedging* ve eşdizimler.
  - **Faz 3 (Gün 41–60 · 78→85+ YDS):** Devrik yapılar (*inversion*), ince nüanslı bağlaçlar (*albeit, notwithstanding, lest, insofar as*), çürütme/doğrulama fiilleri ve üst düzey akademik pasajlar.
  - Her gün **5 farklı ÖSYM alanı**: Sağlık & Tıp, Fen & Teknoloji, Çevre & Doğa, Sosyal & Psikoloji, Tarih & Ekonomi.
  - Gün kartına basıldığında **yalnızca o günün modülü** açılır.
- **Cümle Eşleştirmeli Okuma & Gizli Türkçe Butonu:**
  - Türkçe çeviri varsayılan olarak **gizlidir**; tek butonla açılıp kapanır.
  - Hem İngilizce hem Türkçe paragrafta **eşleşik cümle numaraları (`1`, `2`, `3`...)** bulunur.
  - Herhangi bir İngilizce cümleye dokunduğunda: Türkçe açıksa karşılık gelen Türkçe cümle aynı renkle parlar; Türkçe kapalıysa **yalnızca o tek cümlenin çevirisi** anlık olarak altta açılır.
  - Tek tıkla **Paragraf** / **Cümle Cümle** görünümü geçişi ve yazı boyutu (`A-` / `A+`) ayarı.
  - Metin içindeki hedef YDS kelimelerine dokunarak anlamını görebilir ve tek tıkla **★ Unuttum / Tekrara Ekle** diyebilirsin.
- **Akıllı Kelime Tekrarı Testi (Üst Modül):**
  - Yanlış yaptığın veya okurken ★ ile işaretlediğin kelimeleri hafızada tutar ve sonraki testlerde **öncelikli olarak tekrar karşına çıkarır** (art arda 2 doğru cevaba kadar unutulanlar havuzunda takip eder).
  - EN→TR anlam, cümle içi boşluk doldurma (*cloze*) ve eş anlamlı (*synonym*) soru tipleri.
- **300 Gömülü ÖSYM Okuma Sorusu:** 60 gündeki her parçanın altında o parçaya özel 1 adet 5 şıklı ÖSYM okuma-anlama sorusu ve Türkçe çözümü bulunur.
- **⚡ Altın 3'lü & 12 Soru Taktiği Modülü:**
  - 180 soruluk Bağlaç (60), Edat & Gramer (60) ve Phrasal Verb (60) hız matkabı.
  - 8 gruplu Bağlaç Tablosu (`+Cümle` vs `+İsim/V-ing`), 75 Edat Kalıbı ve 90 Phrasal Verb aranabilir cep rehberi.
  - 12 resmi ÖSYM soru türünün her biri için çözüm algoritması ve en sık düşülen sınav tuzağı.
- **🎯 YDS Denemeleri (Mini-YDS + Büyük Denemeler & 80 Soruluk Maraton):**
  - **12 Mini-YDS** (her biri 12 resmi soru türünden 1 soru · 144 soru).
  - **3 Büyük Kamp Denemesi** (her biri 40 soru · 90 dk · `Net × 2,5`) + **2 Tam YDS Maratonu** (80 soru · 180 dk · `Net × 1,25`).
- **📕 Yanlışlarım (Hata Defteri) & Canlı 70+ Koçluk:**
  - Okuma, matkap ve denemelerde yanlış yapılan tüm sorular otomatik olarak şifreli Git hafızasına kaydedilir; doğru çözülene kadar tekrar sorulur.
  - Günlük seri (streak), canlı tahmini YDS puanı ve en yüksek getirili sonraki adım önerisi.
- **Tam AES-256-GCM İçerik & Giriş Şifrelemesi:**
  - Tüm 300 okuma parçası, 2.400 kelime ve 144 Mini-YDS sorusu **PBKDF2-SHA256 (250.000 tur) + AES-256-GCM** ile şifrelenmiştir (`data/*.enc.js`).
  - Giriş şifresi kodda yer almaz; doğru şifre girilmeden ne siteden ne de public GitHub reposundan içerikler okunamaz.
  - Telefonda **"Bu cihazda oturumu hatırla"** seçiliyse her gün tekrar şifre sormaz; üstteki çıkış butonuyla istenildiği an yeniden kilitlenebilir.
- **Public Repo Uyumlu Şifreli Git İlerleme Takibi (AES-256-GCM):**
  - Repo **Public** olsa bile ilerlemen tarayıcıda **PBKDF2-SHA256 (250.000 tur) + AES-256-GCM** ile şifrelenerek doğrudan Git reposundaki `progress/yds-progress.enc.json` dosyasına commit edilir.
  - Dışarıdan bakan hiç kimse skorlarını, unuttuğun kelimeleri veya çalışma geçmişini okuyamaz; buna rağmen her çalışma Git commit geçmişinde saklanır ve istediğin eski sürüme dönebilirsin.
  - **Telefona Aktar (Şifreli Kurulum Kodu):** PC'den repo + token ayarını parolanla şifreleyip tek bir `YDSSETUP1:...` koduna dönüştürerek arkadaşının telefonuna 10 saniyede bağlayabilirsin.
  - Aynı public repoda farklı kişiler kendi dosya adlarıyla (örn. `progress/ayse.enc.json`, `progress/can.enc.json`) ve kendi parolalarıyla bağımsız ilerleme tutabilir.

## GitHub Pages ile 2 Dakikada Yayına Alma

1. Repo sayfasına git: `https://github.com/furkanpx/YDS`
2. **Settings → Pages → Build and deployment → Branch: `main` / `/ (root)` → Save** seç.
3. 1 dakika içinde siten yayında: `https://furkanpx.github.io/YDS/`

## Şifreli Git İlerleme Takibi Kurulumu (Sadece 1 Kez)

1. GitHub'da **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token** yoluna git.
2. **Repository access** kısmından **Only select repositories** seçip yalnızca `YDS` reposunu işaretle.
3. **Permissions → Repository permissions → Contents: `Read and write`** ver ve token'ı oluştur *(token asla repoya yazılmaz, yalnızca tarayıcıda kalır)*.
4. Siteyi aç, sağ üstteki **🔒 (Kilit)** butonuna bas:
   - Kullanıcı adı ve repo adı GitHub Pages'te otomatik dolar.
   - Token'ı ve kendi belirlediğin **Şifreleme Parolasını** gir, **Otomatik Git Commit** kutusunu işaretle ve **🔒 Şifrele & Git'e Kaydet** de.
5. **Arkadaşının Telefonuna Bağlamak İçin:**
   - Aynı pencerede **📱 Telefona Aktar** sekmesinden **🔐 Şifreli Kod Üret**'e bas.
   - Kodu WhatsApp'tan gönder, parolayı ayrıca söyle. Arkadaşın telefondan siteyi açıp **🔒 → Telefona Aktar** sekmesine kodu ve parolayı 1 kez girince telefonu da şifreli Git takibine bağlanır!

## Yerel Kullanım

Hiçbir sunucu kurulumu gerekmez; `index.html` dosyasını doğrudan tarayıcıda açarak kullanabilirsin.
