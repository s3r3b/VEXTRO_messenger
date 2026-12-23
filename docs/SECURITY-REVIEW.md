# Audyt bezpieczeństwa i gotowości MVP — VEXTRO Messenger

Data audytu: 2026-12-23
Wersja: przed MVP 1.0.0
Gałąź: `mvp-hardening-and-ui`

## Werdykt

Projekt nie jest jeszcze gotowy do wydania MVP 1.0.0.

Zaimplementowane są podstawowe ekrany Androida, infrastruktura relaya, protokół E2EE, trwały outbox/inbox, SecureStore i testy jednostkowe, ale pozostały krytyczne luki rejestracyjne i transportowe oraz problem kompilacji Androida.

## Ustalenia bezpieczeństwa

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🔴 CRITICAL | apps/server/src/server.ts | 178-224 | Rejestracja `register_bundle` jest akceptowana bez uprzedniej własności konta; arbitralny `accountId` może zostać zarezerwowany kluczem atakującego i uniemożliwić rejestrację prawdziwemu właścicielowi. | 9/10 |
| 2 | 🟠 HIGH | apps/server/src/server.ts / apps/mobile/src/core/VextroClient.ts / apps/mobile/app/(auth)/setup.tsx | 34-35 / 351-358 / 51-62 | Dopuszczalne jest `ws://` bez szyfrowania transportu. Active MITM może przechwycić metadane, paczki kluczy i podstawić kontaktowy bundle przy pierwszym kontakcie. | 9/10 |
| 3 | 🟠 HIGH | docker-compose.relay.yml | 3-9, 21-27 | PostgreSQL jest wystawiony na porcie 5432 z domyślnymi hasłami `vextro/vextro-dev`, co naraża dane relaya i kolejkę offline. | 9/10 |
| 4 | 🟡 MEDIUM | apps/server/src/server.ts / apps/mobile/src/core/VextroClient.ts / apps/mobile/src/core/MobileStorageAdapter.ts | 286-291 / 272-275 / 71-79 | Uzupełnianie OPK nie zostało zaimplementowane. Brak rotacji signed prekey oraz atomowego kasowania prywatnego OPK po inicjalizacji sesji. | 9/10 |
| 5 | 🟡 MEDIUM | apps/server/src/server.ts / apps/server/src/relay.ts | 128-133 / 5-28 | Routing jest prowadzony wyłącznie po `accountId`, a nadawca może przesłać dowolny `sender.deviceId`; serwer nie wiąże go z uwierzytelnioną sesją urządzenia. | 8/10 |
| 6 | 🟡 MEDIUM | apps/server/src/server.ts / packages/crypto-rs/src/lib.rs | 129-164 / 356-362, 401-414 | Szyfrogram nie wiąże kryptograficznie nagłówka ratcheta, nadawcy, odbiorcy, `conversationId` i `messageId` jako AD. | 8/10 |
| 7 | 🟠 HIGH | apps/mobile/android/app/src/main/java/com/vextro/messenger/MainApplication.kt / VextroCryptoPackage.kt | 20-23 / 7 | Moduł Androida był częścią błędnej konfiguracji ReactPackage i nie kompilował się. Wystąpił również konflikt namespace biblioteki i aplikacji. Namespace modułu został zmieniony z `com.vextro.messenger` na `com.vextro.crypto`; pełny build Androida musi zostać ponownie zweryfikowany. | 10/10 |

## Naprawione wcześniej

- Relay weryfikuje podpis signed prekey przy rejestracji.
- Challenge-auth Ed25519 ma TTL 60 sekund i jednorazową ważność.
- Przychodzące identity keys są pinowane symetrycznie i zmiana jest blokowana.
- `MAX_SKIP` w Double Ratchet jest ograniczony do 1000.
- Powtórne użycie tego samego `messageId` z inną treścią zwraca konflikt.
- OPK jest wydawany przez atomowe `DELETE ... RETURNING`.
- Bridge Expo/JNI wystawia funkcję `sign`.
- Prywatne klucze są przechowywane przez SecureStore.
- Nie wykonano plaintext fallback przy braku natywnego modułu.

## Wynik weryfikacji

### Zaliczone

- `pnpm check`: 6/6 zadań przechodzi.
- Testy TypeScript przechodzą.
- Testy Rust: 20/20 przechodzą.
- Expo Android export przechodzi.
- Zbudowano oba `.so`:
  - `arm64-v8a`: SHA-256 `2f1479bbc0a7bf8df2cc5d11c6dee482d34e040d0189a2f14165257db6ecd89d`
  - `x86_64`: SHA-256 `2257dc7e98c7982c24d0ff91919db6886d1071ea55e92d8f6c2f309d201394c0`
- Rust, JSON fasady i format protokołu zostały sprawdzone kompilacyjnie i testowo.
- Namespace modułu `vextro-crypto` został rozdzielony od namespace aplikacji:
  - aplikacja: `com.vextro.messenger`
  - moduł: `com.vextro.crypto`
- Usunięto ręczny `VextroCryptoPackage`, który był błędną klasą `ReactPackage`;
  VextroCryptoModule jest teraz włączany przez autolinking Expo.

### Niezaliczone

- Po naprawie namespace i usunięciu błędnego `VextroCryptoPackage` build Kotlin przeszedł ten etap.
- Pełny wynik ostatniej kompilacji APK nie został ukończony w tej sesji; wymagany jest ponowny,
  nieprzerwany build `./gradlew --no-daemon assembleDebug`.
- Relay z PostgreSQL i acceptance test nie zostały ukończone.
- Nie wykonano testu dwóch urządzeń Android.
- Nie wykonano testu restartu, kolejki offline i odzysku tożsamości na urządzeniach.

## Braki funkcjonalne MVP

### 1. Głuchy silnik

Istnieje pełna architektura relaya i WebSocket, ale produkcyjnie niezweryfikowany jest cały łańcuch z bazą i APK:

- brak potwierdzonego uruchomienia relaya z PostgreSQL,
- brak potwierdzonych migracji na nowej bazie,
- brak wykonania acceptance testu,
- brak potwierdzonego działania reconnect i outbox po restarcie procesu.

### 2. Rejestracja i logowanie

Ekran rejestracji i logowania istnieje. Brakuje jednak dostatecznej ochrony przed przejęciem `accountId`:

- nie ma własności rejestracji dowiedzionego poza podpisem klucza, który najpierw przypisuje konto,
- nie ma recovery/rejestracji nowego urządzenia,
- `deviceId` nie jest silnie wiązany z serwerową wersją tożsamości,
- brak kompletnej implementacji szyfrowanego backupu/restore.

### 3. Dodawanie znajomego

UI obsługuje wpisanie ID i nazwę rozmówcy oraz stworzenie lokalnej rozmowy.

Brak:

- weryfikacji, że `accountId` istnieje przed utworzeniem rozmowy,
- potwierdzenia istnienia bundle i jego dostępności,
- QR/kodu bezpieczeństwa lub porównania safety number w UI czatu,
- pełnego rozróżnienia po nazwy lokalne vs. sprawdzona tożsamość.

### 4. Lista czatów i czat

Ekran listy rozmów i czatu istnieje.

Brak potwierdzenia po realnym:

- online delivery,
- offline delivery,
- ponownym połączeniu,
- restartach aplikacji,
- zmianie relay address,
- 5000/5001 znakach,
- kolejności 3 wiadomości offline.

### 5. E2EE

Warstwa kryptograficzna ma testy jednostkowe i negatywne testy Rust, ale nadal nie spełnia standardu gotowego release:

- muszą zostać naprawione AD nagłówka i wiązanie X3DH,
- OPK pozostaje niewykasowany po stronie aplikacji,
- signed prekey i identity nie rotują,
- transport `ws://` może być użyty poza localhost,
- brak paddingu/sealed sender i multi-device,
- brak publicznego audytu własnego KDF i Double Ratchet,
- brak zewnętrznego audytu kryptografii.

## Blokady Go/No-Go

MVP 1.0.0 powinno pozostać NO-GO, dopóki nie są spełnione wszystkie punkty:

1. APK Androida kompiluje się i uruchamia na emulatorze oraz urządzeniu.
2. Moduł `libvextro_crypto_rs.so` ładuje się bez `UnsatisfiedLinkError`.
3. Nie można zarejestrować `accountId` cudzym kluczem.
4. Producentowa konfiguracja wymusza `wss://` poza siecią lokalną.
5. PostgreSQL nie jest publicznie wystawiony i ma silne, sekretne poświadczenia.
6. Dwa urządzenia realizują rejestrację, pierwszą wiadomość, odpowiedź i offline.
7. Restart zachowuje klucze, sesje, listę czatów i outbox.
8. 5000 znaków przechodzi, 5001 jest blokowane.
9. Modyfikacja ciphertextu, replay i nieprawidłowy bundle są odrzucane.
10. Plaintext i prywatne klucze nie trafiają do logów, AsyncStorage ani serwera.
11. Jest działające szyfrowane backup/restore lub jawna ścieżka utraty konta.
12. CI zawiera testy TypeScript, Rust i relay z PostgreSQL.

## Rekomendowana kolejność napraw

1. Naprawić kompilację Androida i konflikt namespace modułu.
2. Naprawić konfigurację `VextroCryptoPackage` dla aktualnego React Native/Expo.
3. Zabezpieczyć rejestrację konta i relację `accountId ↔ identityKey`.
4. Wymusić `wss://`, usunąć publiczny PostgreSQL i silne domyślne hasła.
5. Naprawić wiązanie sender/device w relayu.
6. Wprowadzić replenishment OPK i rotację signed prekey.
7. Dodać kryptograficzne AD nagłówków i identyfikatorów.
8. Ukończyć test relay i scenariusz dwóch urządzeń Android.
9. Dodać weryfikację/backup/restore oraz release build.
10. Dopiero wtedy oznaczyć MVP 1.0.0 jako gotowe do Internal Testing.
