# Build IPA (iOS) untuk Partads

Dokumen ini menyiapkan proyek web `NOTASI ANGKA BARU` agar bisa dibungkus menjadi aplikasi iOS dan diekspor sebagai file `.ipa`.

## 1) Prasyarat Mesin

- macOS terbaru yang kompatibel dengan Xcode
- Xcode (App Store) + Xcode Command Line Tools
- Apple Developer Account aktif (wajib untuk signing/export `.ipa`)
- Node.js 20+ dan npm
- CocoaPods (`sudo gem install cocoapods` atau `brew install cocoapods`)

Cek cepat:

```bash
xcodebuild -version
node -v
npm -v
pod --version
```

## 2) Prasyarat Proyek (sudah ditambahkan)

- `capacitor.config.json`
- Script npm:
  - `build:web`
  - `ios:add`
  - `ios:sync`
  - `ios:open`
  - `ios:doctor`
- Staging web assets: `scripts/build-web.js`

## 3) Instal Dependensi

```bash
npm install
```

## 4) Atur Identitas Aplikasi iOS

Edit `capacitor.config.json`:

- `appId`: ganti ke bundle id final Anda (mis. `com.namaanda.partads`)
- `appName`: nama aplikasi di iPhone

Contoh:

```json
{
  "appId": "com.namaanda.partads",
  "appName": "Partads",
  "webDir": "web"
}
```

## 5) Generate Proyek iOS

Jalankan sekali (jika folder iOS belum ada):

```bash
npm run ios:add
```

Lalu setiap ada perubahan web:

```bash
npm run ios:sync
```

## 6) Buka Xcode

```bash
npm run ios:open
```

Di Xcode:

1. Pilih target `App`.
2. Tab **Signing & Capabilities**:
   - pilih Team
   - pastikan Bundle Identifier unik
   - pastikan Signing Certificate dan Provisioning Profile valid
3. Tab **General**:
   - atur Version dan Build
   - set ikon aplikasi (AppIcon) jika perlu

## 7) Build Archive dan Ekspor IPA

Dari Xcode:

1. Pilih device tujuan: **Any iOS Device (arm64)**
2. Menu **Product > Archive**
3. Setelah archive selesai, Organizer terbuka
4. Klik **Distribute App**
5. Pilih metode distribusi (App Store / Ad Hoc / Development)
6. Export sampai menghasilkan file `.ipa`

## 7b) Alternatif Otomatis via Terminal (xcodebuild)

1. Salin template export options:

```bash
cp ios/exportOptions.example.plist ios/exportOptions.plist
```

2. Edit `ios/exportOptions.plist`:
  - ganti `teamID` dengan Team ID Apple Developer Anda
  - sesuaikan `method` (`app-store`, `ad-hoc`, atau `development`)

3. Jalankan build IPA:

```bash
npm run ios:build-ipa
```

Atau langsung kirim Team ID lewat environment variable:

```bash
IOS_TEAM_ID=ABCDE12345 npm run ios:build-ipa
```

Variabel opsional:

- `IOS_SCHEME` (default: `App`)
- `IOS_CONFIGURATION` (default: `Release`)
- `IOS_ALLOW_PROVISIONING_UPDATES` (default: `1`)
- `EXPORT_OPTIONS_PATH` (default: `ios/exportOptions.plist`)

Output:

- Archive: `build/ios/Partads.xcarchive`
- IPA: `build/ios/export/*.ipa`

Catatan:

- Script ini tetap membutuhkan signing valid di mesin Anda (certificate + provisioning profile).
- Jika ingin Ad Hoc, Anda bisa pakai template `ios/exportOptions.ad-hoc.example.plist` sebagai titik awal.

## 8) Update Setelah Perubahan Kode

Setiap kali mengubah HTML/JS/CSS:

```bash
npm run ios:sync
```

Lalu build archive lagi dari Xcode.

## Troubleshooting Singkat

- Jika `pod` error: jalankan `pod repo update`, lalu dari folder iOS jalankan `pod install`.
- Jika signing gagal: cek Team, certificate, provisioning profile, dan bundle id.
- Jika aset web tidak terupdate di iOS: ulangi `npm run ios:sync`.

## Diagnostik Signing Otomatis

Jalankan:

```bash
npm run ios:signing-check
```

Perintah ini menampilkan:

- Bundle ID proyek iOS saat ini
- Team yang tertulis di proyek (jika ada)
- Sertifikat code signing di Keychain
- Provisioning profile yang tersedia beserta Team/App ID

Jika Anda melihat error seperti:

- `No account for team ...`
- `No profiles for 'com.partads.notasiangka' were found`

maka login Apple ID Developer yang benar di Xcode, pilih Team di Signing & Capabilities, lalu build sekali dari Xcode agar provisioning profile dibuat otomatis.
