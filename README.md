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
- **Mini-YDS Denemeleri (Üst Modül):**
  - **12 kademeli deneme** (60–65 YDS'den 85+ YDS'ye), her denemede ÖSYM YDS'deki **12 resmi soru türünün her birinden 1 soru** (toplam 144 soru, detaylı Türkçe çözümlü) + soru türü bazlı başarı analizi.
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
