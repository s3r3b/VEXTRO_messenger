# VextroCrypto (Expo local module, Android)

Most między React Native a fasadą kryptograficzną w Ruście
(`packages/crypto-rs`). Moduł jest autolinkowany przez Expo
(`expo-module.config.json`), więc nie wymaga ręcznej rejestracji
w `MainApplication` ani commitowanego katalogu `apps/mobile/android`.

## Jak to działa

- `VextroCryptoModule.kt` (pakiet `com.vextro.messenger`) wystawia sześć
  funkcji asynchronicznych: `createPrekeyBundle`, `initOutboundSession`,
  `initInboundSession`, `encryptMessage`, `decryptMessage`, `sign`.
- Każda deleguje do metody `external`, której implementacja w Ruście jest
  eksportowana pod nazwą JNI zgodną z klasą, np.
  `Java_com_vextro_messenger_VextroCryptoModule_nativeCreatePrekeyBundle`.
- Biblioteka `libvextro_crypto_rs.so` jest ładowana przy starcie klasy.
  Jej brak = twardy błąd (fail closed), bez fallbacku do kryptografii w JS.
- Wyniki wracają jako stringi JSON z fasady Rust; `null` z warstwy natywnej
  zamieniany jest na wyjątek z nazwą operacji.

## Budowanie biblioteki Rust

Wymagania: Rust, `cargo-ndk`, Android SDK + NDK w katalogu z prawami zapisu
dla Gradle (ustaw `ANDROID_HOME`/`ANDROID_SDK_ROOT`).

```bash
cd packages/crypto-rs
./build-android.sh
```

Skrypt buduje `arm64-v8a` i `x86_64` i kopiuje `.so` do
`android/src/main/jniLibs/<abi>/` tego modułu. Pliki `.so` nie są
commitowane — buduje się je lokalnie albo w CI.

## Uruchomienie aplikacji

```bash
cd apps/mobile
npx expo prebuild --platform android
npx expo run:android
```

Moduł natywny nie działa w Expo Go — potrzebny jest development build.

## Pozostałe platformy

Web użyje tego samego crate'a Rust skompilowanego do WebAssembly,
a desktop (np. Tauri) wywoła go natywnie. Interfejs fasady JSON jest
wspólny dla wszystkich klientów.
