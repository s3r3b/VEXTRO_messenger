# VEXTRO Messenger — plan dojścia do MVP 1.0.0

**Status dokumentu:** plan wykonawczy  
**Data opracowania:** 2026-12-23  
**Repozytorium:** [`s3r3b/VEXTRO_messenger`](https://github.com/s3r3b/VEXTRO_messenger)  
**Gałąź bazowa:** `mvp-hardening-and-ui`  
**HEAD sprawdzony podczas analizy:** `ad963648ca2072305413dede22a65671bedc63e0`  
**Werdykt początkowy:** **NO-GO dla MVP 1.0.0**

---

## 1. Cel i zasady realizacji

Celem jest dostarczenie niewielkiego, ale rzeczywiście działającego komunikatora Android z szyfrowaniem end-to-end (E2EE), własną tożsamością kryptograficzną, relayem WebSocket i trwałą kolejką offline.

Nie uznajemy funkcji za ukończoną tylko dlatego, że kod się kompiluje albo agent zgłosił `fixed`. Każdy podetap musi mieć:

1. jasno określony problem i zakres zmiany;
2. test odtwarzający problem;
3. minimalną poprawkę;
4. test potwierdzający naprawę;
5. kontrolę regresji w powiązanych komponentach;
6. zapis wyniku w dokumentacji i osobny, czytelny commit.

**Zasada bezpieczeństwa:** żadnego plaintext fallback. Jeśli natywny moduł Rust, klucz lub sesja E2EE są niedostępne albo nieprawidłowe, operacja ma zakończyć się błędem — nie wolno po cichu przechodzić na niezabezpieczony tryb.

**Zasada pracy z Git:** prace odbywają się na `mvp-hardening-and-ui`. Zmiany commitowane są małymi, tematycznymi commitami. Nie commitujemy wygenerowanych katalogów Android `build/`, `node_modules/`, `dist/`, cache Gradle ani wygenerowanych bibliotek `.so`.

---

## 2. Stan projektu na początku planu

### 2.1. Elementy istniejące według audytu i inspekcji repozytorium

- Aplikacja Android oparta na Expo 57 i React Native 0.86.
- Ekrany rejestracji/logowania, listy rozmów i czatu.
- Relay Fastify + WebSocket.
- PostgreSQL i schemat Drizzle dla tożsamości, OPK i kolejki offline.
- Moduł natywny Expo `VextroCrypto` łączący aplikację z Rust przez JNI.
- Rust/libsodium: generowanie kluczy, X3DH, Double Ratchet i fasada JSON.
- Expo SecureStore dla prywatnych kluczy i stanu sesji.
- Trwały outbox/inbox oraz przechowywanie historii poprzez `securePersistStorage`.
- Testy TypeScript, Rust i relay acceptance.
- Workflow GitHub Actions z jobami `check`, `rust` i `relay`.

### 2.2. Zweryfikowany stan CI

W przebiegu CI dla sprawdzonego HEAD:

| Job | Wynik |
|---|---|
| `check` | PASS |
| `rust` | PASS |
| `relay` | FAIL |

Log joba `relay` wskazał:

```text
Error [ERR_MODULE_NOT_FOUND]:
Cannot find module 'packages/crypto/src/CryptoVault'
imported from packages/crypto/src/index.ts
```

Następnie test otrzymał `ECONNREFUSED 127.0.0.1:3001`, ponieważ proces serwera nie uruchomił się poprawnie. Błąd występuje przed właściwą weryfikacją całego przepływu WebSocket.

Przebieg: https://github.com/s3r3b/VEXTRO_messenger/actions/runs/51274129621

### 2.3. Ważne obserwacje z kodu aktualnej gałęzi

1. `apps/server/src/server.ts`: niezarejestrowany klient może zgłosić dowolny `accountId`; pierwszy zapis wiąże go z kluczem klienta. To pozwala na zajęcie identyfikatora przed prawdziwym właścicielem. Dodatkowo ścieżka rejestracji używa później `onConflictDoUpdate`, więc całą semantykę pierwszego utworzenia i aktualizacji bundle trzeba uporządkować transakcyjnie.
2. `apps/mobile/src/core/VextroClient.ts`: `normalizeServerUrl()` domyślnie dopisuje `ws://`, a `setup.tsx` akceptuje `ws://`. Produkcyjny klient nie wymusza więc bezpiecznego transportu.
3. `docker-compose.relay.yml`: zawiera domyślne poświadczenia `vextro/vextro-dev` i mapowanie portu PostgreSQL `5432:5432`. Może to być konfiguracja wyłącznie deweloperska, ale nie może być użyta jako produkcyjna.
4. `apps/server/src/server.ts` i `apps/server/src/relay.ts`: aktywne połączenie jest indeksowane po `accountId`, a `sender.deviceId` z koperty nie jest porównywany z urządzeniem uwierzytelnionym na danym WebSocket.
5. `packages/crypto-rs/src/lib.rs`: Double Ratchet używa `secretbox::seal/open`. Konstrukcja zapewnia uwierzytelnienie szyfrogramu, ale nie obsługuje Associated Data (AAD), przez co nagłówek ratcheta i kontekst koperty nie są kryptograficznie związane z szyfrogramem.
6. `apps/mobile/src/core/VextroClient.ts`: serwer zgłasza `prekeys_low`, ale klient jedynie raportuje TODO — uzupełnianie OPK nie jest gotowe.
7. `apps/mobile/src/core/MobileStorageAdapter.ts`: istnieje `removeOneTimePrekey()`, lecz trzeba potwierdzić i dodać jego wywołanie po udanym zużyciu OPK w obsłudze pierwszej wiadomości.
8. Rejestracja i logowanie wymagają rozdzielenia. Obecna obsługa `UNKNOWN_ACCOUNT` automatycznie wywołuje `registerNewAccount()`. Nieprawidłowe ID podane podczas logowania nie może powodować generowania nowej tożsamości ani nadpisania lokalnych kluczy.
9. `apps/server/acceptance.mjs`: testuje deduplikację, ale serwer usuwa rekord wiadomości po ACK `delivered` i właśnie w tej tabeli sprawdza duplikaty. Po usunięciu rekordu nie ma trwałego rejestru użytych `messageId`; replay po dostarczeniu może ponownie przejść.
10. Obsługa `message_ack` wymaga sprawdzenia, czy serwer usuwa rekord wyłącznie po poprawnym potwierdzeniu `delivered` i czy ACK pochodzi od właściwego, uwierzytelnionego odbiorcy.
11. `apps/mobile/modules/vextro-crypto/android/build.gradle` używa namespace `com.vextro.crypto`, natomiast klasa Kotlin ma pakiet `com.vextro.messenger`. Pakiet klasy, wpis Expo autolinking i nazwy JNI muszą pozostać spójne. Nie zmieniać ich mechanicznie bez sprawdzenia wygenerowanych nazw JNI.
12. Projekt Expo generuje `apps/mobile/android` przez Prebuild. Nie należy traktować tego katalogu jako źródła ręcznie utrzymywanego, jeżeli repozytorium opiera się na generowaniu go podczas builda.
13. `setup.tsx` wyświetla numer bezpieczeństwa oparty na prostym FNV. Nie jest to odpowiedni kryptograficzny fingerprint do niezależnego porównywania tożsamości rozmówców; należy zastąpić go fingerprintem z kryptograficznego hasha z kanonicznie zakodowanych kluczy obu stron.

### 2.4. Wyniki pozytywne, które należy zachować

Według audytu z 2026-12-23:

- `pnpm check`: 6/6 zadań przechodzi.
- Testy Rust: 20/20 przechodzi.
- Expo Android export przechodzi.
- Biblioteki Rust `.so` zbudowano dla `arm64-v8a` i `x86_64`.
- Relay weryfikuje podpis signed prekey.
- Challenge-auth Ed25519 ma TTL 60 sekund i jednorazowe wykorzystanie po stronie obsługi połączenia.
- Identity keys kontaktów są pinowane symetrycznie (TOFU), a zmiana jest blokowana.
- `MAX_SKIP` w Double Ratchet jest ograniczony do 1000.
- Konflikt tego samego `messageId` z inną kopertą jest odrzucany, dopóki rekord istnieje.
- Pobieranie OPK po stronie serwera korzysta z atomowego `DELETE ... RETURNING`.
- Prywatne klucze są przechowywane przez SecureStore.
- Brak natywnego modułu nie uruchamia plaintext fallback.

**Uwaga:** wyniki audytu są punktem wyjścia, a nie dowodem, że każdy test nadal przechodzi na każdej zmianie. Każdy etap uruchamia odpowiednie testy ponownie.

---

# 3. Plan wykonawczy

## ETAP 1 — Stabilizacja Androida, Rust bridge i CI

**Priorytet:** BLOKUJĄCY  
**Cel:** uzyskać powtarzalny build APK, sprawne ładowanie natywnej biblioteki Rust oraz zielony pipeline dla podstawowych testów i relaya.

### 1.1 — Audyt i naprawa konfiguracji Android/Expo

1. **[ZALICZONE]** Sprawdzić `apps/mobile/modules/vextro-crypto/expo-module.config.json` i potwierdzić, że Expo wykrywa `com.vextro.messenger.VextroCryptoModule`.
   Potwierdzenie: `npx expo-modules-autolinking search --platform android --json` wykrywa pakiet `vextro-crypto`;
   `resolve --platform android --json` zwraca moduł klasy `com.vextro.messenger.VextroCryptoModule`.
   Usunięto duplikat tej klasy z `apps/mobile/android/app/src/main/java`, aby uniknąć podwójnej rejestracji.
2. **[ZALICZONE]** Sprawdzić pakiet Kotlin w `VextroCryptoModule.kt` oraz rzeczywiste nazwy eksportowanych funkcji JNI w Rust.
   Potwierdzenie: klasa `com.vextro.messenger.VextroCryptoModule` ma pakiet zgodny z prefiksem eksportów JNI.
   Wszystkie sześć metod `external` ma odpowiadające symbole w Rust: `nativeCreatePrekeyBundle`,
   `nativeInitOutboundSession`, `nativeInitInboundSession`, `nativeEncryptMessage`,
   `nativeDecryptMessage` i `nativeSign`.
   Symbole są obecne w bibliotekach `arm64-v8a` i `x86_64`.
3. **[ZALICZONE]** Sprawdzić, czy `namespace "com.vextro.crypto"` jest poprawny dla modułu bibliotecznego i nie wymaga zmiany pakietu klasy Kotlin.
   Potwierdzenie: `namespace` Android identyfikuje wygenerowany R namespace modułu `com.vextro.crypto`; nie jest pakietem klasy ani application ID.
   Klasa zachowuje pakiet `com.vextro.messenger`, zgodny z JNI i `expo-module.config.json`; zmiana pakietu Kotlin nie jest wymagana.
   Pełny build jest zablokowany w tym środowisku brakiem skonfigurowanego Android SDK (`ANDROID_HOME`/`ANDROID_SDK_ROOT` i `sdk.dir`).
4. **[ZALICZONE]** Sprawdzić, czy `libvextro_crypto_rs.so` jest budowana dla ABI obsługiwanych przez MVP.
   Potwierdzenie: skrypt `packages/crypto-rs/build-android.sh` buduje wyłącznie `arm64-v8a` i `x86_64`.
   W obu katalogach `android/src/main/jniLibs/<abi>/` istnieje `libvextro_crypto_rs.so`;
   `readelf` potwierdził AArch64 dla `arm64-v8a` i ELF64 x86-64 dla `x86_64`.
5. **[ZALICZONE]** Przyjąć na MVP minimum `arm64-v8a` oraz `x86_64` (fizyczne telefony Android i emulator x86_64). Nie deklarować obsługi ABI, dla których nie istnieje biblioteka.
   Potwierdzenie: `reactNativeArchitectures` w `apps/mobile/android/gradle.properties` ograniczono do `arm64-v8a,x86_64`.
   Usunięto deklarację `armeabi-v7a` i `x86`, dla których nie istnieje `libvextro_crypto_rs.so`.
   Konfiguracja została utrwalona w pluginie Expo `apps/mobile/plugins/android-abis.js`,
   więc ponowne uruchomienie prebuilda przywraca tę listę ABI.
6. **[ZALICZONE]** Zweryfikować konfigurację NDK, CMake, Java i Gradle.
   Potwierdzenie: Java 17 i Gradle Wrapper 9.3.1 działają; Expo ustawia NDK `27.1.12297006`,
   min/compile/target SDK odpowiednio `24/36/36`, Kotlin `2.1.20` i build tools `36.0.0`.
   CMake 3.22.1 jest zainstalowane w Android SDK, ale ten moduł nie używa `CMakeLists.txt`;
   biblioteka Rust jest zbudowana przez `cargo-ndk` i dostarczana jako gotowe `.so` przez `jniLibs`.
   `:vextro-crypto:assembleDebug` kończy się `BUILD SUCCESSFUL`.
7. **[ZALICZONE]** Wygenerować projekt Android przez Expo Prebuild i sprawdzić wynik autolinkingu.
   Potwierdzenie: `npx expo prebuild --platform android --clean` regeneruje projekt bez błędów.
   `expo-modules-autolinking search/resolve` wykrywa moduł `vextro-crypto` i klasę
   `com.vextro.messenger.VextroCryptoModule`, bez duplikatów.
   Po Prebuild Gradle projektu zawiera `:vextro-crypto`, a duplikat `VextroCryptoModule.kt`
   nie istnieje w `apps/mobile/android/app/src/main/java`.
8. Wykonać czysty build `assembleDebug`.
9. Nie zmieniać JNI, namespace ani pakietów Kotlin bez testu, który potwierdzi poprawność rejestracji metod natywnych.

**Kryterium odbioru:** APK `Debug` buduje się bez błędu; aplikacja uruchamia się i wszystkie wymagane operacje natywne Rust są dostępne bez `UnsatisfiedLinkError`.

### 1.2 — Naprawa startu serwera w CI

1. Odtworzyć błąd `ERR_MODULE_NOT_FOUND` z joba `relay`.
2. Zweryfikować konfigurację `packages/crypto/package.json`, eksporty `src/index.ts` i sposób bundlowania `apps/server`.
3. Wybrać jeden spójny sposób uruchamiania workspace package na serwerze:
   - poprawne budowanie pakietu do JavaScript i eksportów zgodnych z Node; albo
   - uruchamianie serwera przez runtime obsługujący TypeScript (np. `tsx`) wraz z poprawną konfiguracją modułów.
4. Nie pozostawiać w produkcyjnym bundle importu do źródłowego `.ts`, którego Node nie potrafi załadować.
5. Zmienić krok CI tak, aby sprawdzał faktyczną odpowiedź `/health`, a nie tylko możliwość otwarcia TCP na porcie 3001.
6. Jeżeli serwer nie uruchomi się w określonym czasie, job ma przerwać się z logiem procesu serwera.
7. Dopiero po poprawnym `/health` uruchamiać `acceptance.mjs`.

**Kryterium odbioru:** job `relay` uruchamia serwer i dochodzi do testów WebSocket; brak `ERR_MODULE_NOT_FOUND` i `ECONNREFUSED`.

### 1.3 — Ustabilizowanie testu relay acceptance

1. Naprawić problemy startowe wskazane w 1.2.
2. Uruchomić aktualny `apps/server/acceptance.mjs` lokalnie i w GitHub Actions.
3. Upewnić się, że migracje/schemat PostgreSQL są przygotowywane na czystej bazie.
4. Zapewnić sprzątanie procesów i połączeń po teście.
5. Sprawdzić test rejestracji dwóch kont, challenge-auth, pobrania bundle, dostarczenia online, ACK, deduplikacji i kolejki offline.
6. Dodatkowe przypadki bezpieczeństwa i idempotencji zostaną rozszerzone w Etapie 5.

**Kryterium odbioru:** bieżący zestaw acceptance przechodzi powtarzalnie na lokalnym PostgreSQL i w CI.

### 1.4 — Dodanie Android build do GitHub Actions

1. Dodać osobny job `android-build`.
2. Skonfigurować Java JDK, Android SDK, NDK i CMake zgodne z lokalnym środowiskiem projektu.
3. Zainstalować Rust oraz targety Android wymagane przez `build-android.sh`.
4. Zbudować `.so` dla obsługiwanych ABI.
5. Wykonać Expo Prebuild.
6. Wykonać `:app:assembleDebug`.
7. Sprawdzić, czy APK istnieje; opcjonalnie zachować APK jako artifact CI do testów wewnętrznych.
8. Nie commitować wygenerowanych bibliotek, APK ani katalogów `build/` do repozytorium.

**Kryterium odbioru Etapu 1:** `check`, `rust`, `relay` i `android-build` przechodzą w GitHub Actions; lokalny APK uruchamia się i ładuje moduł Rust.

---

## ETAP 2 — Bezpieczna tożsamość, rejestracja, logowanie i urządzenie

**Priorytet:** KRYTYCZNY  
**Cel:** uniemożliwić zajęcie cudzej tożsamości, rozdzielić tworzenie konta od logowania i wiązać wiadomości z faktycznie uwierzytelnionym urządzeniem.

### 2.1 — Projekt właściwego modelu rejestracji

1. Zdecydować i opisać semantykę identyfikatora konta.
2. Rekomendowany model MVP: serwer generuje losowy, nieprzewidywalny `accountId` w odpowiedzi na rozpoczęcie rejestracji; klient nie może samodzielnie zarezerwować dowolnego istniejącego ID.
3. Zaprojektować challenge rejestracyjny z krótkim TTL, jednorazowym wykorzystaniem i powiązaniem z kluczem publicznym klienta.
4. Powiązać `accountId`, `identityKey` oraz pierwszy `deviceId` w jednej transakcji bazodanowej.
5. Użyć ograniczeń/unikalnych indeksów i transakcji tak, aby dwie równoczesne rejestracje nie mogły przejąć tego samego konta.
6. Dla istniejącego konta odrzucać próbę rejestracji nowej tożsamości.
7. Aktualizację prekey bundle dopuścić wyłącznie po uwierzytelnieniu właściciela konta.
8. Nie używać `onConflictDoUpdate` do bezwarunkowej podmiany `identityKey`.
9. Zachować osobną, jawnie autoryzowaną procedurę rotacji kluczy na przyszłość.

**Kryterium odbioru:** nie da się zająć istniejącego `accountId` przez samodzielne wysłanie `register_bundle` z cudzym ID.

### 2.2 — Rozdzielenie rejestracji i logowania w aplikacji

1. Wprowadzić jawne operacje `register` i `login` zamiast automatycznej rejestracji po `UNKNOWN_ACCOUNT`.
2. `register` generuje nową tożsamość Rust tylko po świadomym wybraniu tworzenia konta.
3. `login` wymaga istniejącego lokalnego klucza prywatnego i wyłącznie podpisuje challenge.
4. `UNKNOWN_ACCOUNT` podczas logowania ma wyświetlić błąd; nie może wywoływać `generatePrekeyBundle()`.
5. Nie nadpisywać lokalnej tożsamości, jeśli logowanie nie powiedzie się.
6. Dodać obsługę czytelnych stanów: konto nie istnieje, brak lokalnych kluczy, błędny podpis, wygasły challenge, konto już istnieje.
7. Dodać testy regresji dla nieprawidłowego ID podczas logowania oraz przerwanej rejestracji.

**Kryterium odbioru:** logowanie nie tworzy kont i nie generuje ani nie nadpisuje kluczy; rejestracja jest osobną, świadomą operacją.

### 2.3 — Silne powiązanie `accountId` ↔ `deviceId`

1. Dodać tabelę/rejestr urządzeń powiązanych z kontem.
2. W MVP dopuścić jedno aktywne urządzenie (primary) na konto, ale model danych nie powinien blokować przyszłego multi-device.
3. Po challenge-auth ustawiać na połączeniu `currentUserId` oraz `currentDeviceId`.
4. Wymagać, aby `sender.accountId` i `sender.deviceId` koperty odpowiadały uwierzytelnionej sesji WebSocket.
5. Weryfikować `recipient.deviceId` zamiast ignorować go lub przyjmować arbitralną wartość.
6. Powiązać ACK z faktycznym urządzeniem odbiorcy i konkretną wiadomością.
7. Zamykać/wyrejestrowywać połączenia bez usuwania nowszego połączenia po reconnect.
8. Dodać testy podszywania się pod cudze urządzenie.

**Kryterium odbioru:** klient nie może wysłać wiadomości z cudzym `deviceId`, a relay wie, które urządzenie jest uwierzytelnione na danym połączeniu.

### 2.4 — Testy bezpieczeństwa rejestracji i auth

Dodać automatyczne testy dla:

- pierwszej rejestracji;
- rejestracji istniejącego ID;
- dwóch równoczesnych prób rejestracji;
- zmiany `identityKey` bez starego klucza;
- logowania bez prywatnego klucza;
- nieprawidłowego podpisu Ed25519;
- wygasłego challenge;
- ponownego użycia challenge;
- podrobionego `sender.deviceId`;
- nieuprawnionego ACK.

**Kryterium odbioru Etapu 2:** wszystkie przypadki negatywne są odrzucane, a prawidłowa rejestracja i logowanie działają na czystej bazie.

---

## ETAP 3 — Bezpieczny transport i infrastruktura produkcyjna

**Priorytet:** KRYTYCZNY  
**Cel:** zabezpieczyć kanał klient–relay i wyeliminować niebezpieczne ustawienia developerskie z konfiguracji produkcyjnej.

### 3.1 — Wymuszenie WSS

1. Zmienić `normalizeServerUrl()` tak, aby brak schematu nie oznaczał automatycznego `ws://` w buildzie produkcyjnym.
2. Produkcyjny build akceptuje wyłącznie `wss://`.
3. `ws://` dopuszczać tylko w jawnie oznaczonym środowisku developerskim i wyłącznie dla lokalnego adresu/testowego LAN.
4. Nie implementować automatycznego downgrade z WSS do WS.
5. Zweryfikować certyfikat TLS po stronie reverse proxy/hostingu.
6. Dodać testy walidacji adresu dla WSS, WS, braku schematu, localhost, prywatnego IP i publicznego hosta.
7. Sprawdzić, czy reconnect zawsze używa tego samego bezpiecznego URL.

**Kryterium odbioru:** produkcyjna aplikacja nie może połączyć się z publicznym relayem przez `ws://`.

### 3.2 — Rozdzielenie konfiguracji Docker dev/prod

1. Zachować wygodną konfigurację developerską, ale wyraźnie oznaczyć ją jako nieprodukcyjną.
2. Usunąć `vextro/vextro-dev` z konfiguracji produkcyjnej.
3. Produkcyjne hasła przekazywać przez sekrety/zmienne środowiskowe, bez zapisywania ich w repozytorium.
4. Nie mapować portu PostgreSQL `5432` na publiczny interfejs produkcyjnego hosta.
5. PostgreSQL ma być osiągalny tylko z prywatnej sieci kontenerów lub przez kontrolowany kanał administracyjny.
6. Użyć osobnego użytkownika DB z minimalnymi wymaganymi uprawnieniami.
7. Sprawdzić ekspozycję portu relaya i reverse proxy.
8. Nie logować `DATABASE_URL` ani sekretów.

**Kryterium odbioru:** produkcyjny PostgreSQL nie jest publicznie dostępny, a domyślne hasło developerskie nie może zostać użyte w konfiguracji produkcyjnej.

### 3.3 — Migracje i integralność bazy

1. Przygotować wersjonowane migracje Drizzle.
2. Nie używać `drizzle-kit push` jako jedynego mechanizmu wdrażania produkcyjnego.
3. Testować migrację od całkowicie pustej bazy PostgreSQL.
4. Testować migrację z poprzedniej wersji schematu.
5. Zweryfikować indeksy unikalne dla `accountId`, urządzeń, `messageId` i OPK.
6. Sprawdzić zachowanie bazy po restarcie i przerwaniu procesu relaya.
7. Zapewnić backup bazy danych relaya i procedurę odtworzenia.

**Kryterium odbioru:** świeża instalacja i aktualizacja istniejącej bazy kończą się poprawnie, a relay odzyskuje działanie po restarcie.

### 3.4 — Limity i ochrona serwera

1. Zachować limit rozmiaru WebSocket frame.
2. Zachować limit długości ID, kluczy, ciphertextu i liczby OPK.
3. Ustalić limity rate dla rejestracji, auth i wiadomości.
4. W produkcji zastosować rate limiting odporny na wiele instancji (limiter w pamięci jednego procesu nie wystarczy przy skalowaniu poziomym).
5. Dodać kontrolę rozmiaru kolejki offline i politykę retencji.
6. Zweryfikować zachowanie przy braku PostgreSQL i pełnej kolejce odbiorcy.
7. Dodać bezpieczne logi diagnostyczne bez plaintextu, kluczy prywatnych i sekretów.

**Kryterium odbioru Etapu 3:** produkcyjny relay działa wyłącznie przez WSS, ma prywatną bazę i kontrolowane limity zasobów.

---

## ETAP 4 — Utwardzenie protokołu E2EE i cyklu życia kluczy

**Priorytet:** KRYTYCZNY  
**Cel:** zapewnić integralność kontekstu każdej wiadomości, poprawne zużywanie i odnawianie prekeys oraz weryfikowalną tożsamość kontaktów.

### 4.1 — Specyfikacja formatu wiadomości i Associated Data

1. Najpierw opisać obecny format koperty i ratchet header w `docs/E2EE-PROTOCOL.md`.
2. Zdefiniować kanoniczną serializację pól — bez niejednoznaczności kolejności, kodowania i normalizacji.
3. Przejść z `secretbox` na sprawdzony AEAD obsługujący AAD (np. XChaCha20-Poly1305 w libsodium, jeżeli pasuje do dostępnego API i implementacji).
4. Powiązać kryptograficznie z szyfrogramem co najmniej:
   - wersję protokołu;
   - `conversationId`;
   - `sender.accountId` i `sender.deviceId`;
   - `recipient.accountId` i `recipient.deviceId`;
   - `messageId`;
   - ratchet header: DH public key, previous chain length i message number.
5. Ustalić, które elementy X3DH są uwierzytelniane przez podpisy, a które przez KDF i pierwszą wiadomość.
6. Zaprojektować wersjonowanie formatu i odrzucanie nieobsługiwanej wersji.
7. Nie wprowadzać niekompatybilnej zmiany po cichu — zmiana formatu wymaga nowej wersji protokołu lub kontrolowanej migracji.

**Kryterium odbioru:** modyfikacja któregokolwiek uwierzytelnionego pola powoduje niepowodzenie weryfikacji/dekryptowania.

### 4.2 — Uzupełnianie i zużywanie OPK

1. Zachować atomowe wydawanie OPK po stronie PostgreSQL.
2. Dodać w fasadzie Rust możliwość generowania nowych OPK bez rotowania Identity Key.
3. Dodać bezpieczny format przesyłania nowych publicznych OPK do relaya.
4. Aktualizować pulę bez usuwania niewykorzystanych kluczy.
5. Dbać o unikalność `keyId` w ramach konta.
6. Po udanej inicjalizacji sesji inbound usunąć wykorzystany prywatny OPK z SecureStore.
7. Usunąć jego ID z indeksu OPK w AsyncStorage.
8. Obsłużyć przypadek, w którym sesja nie została poprawnie zainicjalizowana — nie usuwać klucza przed potwierdzonym sukcesem.
9. Obsłużyć `prekeys_low` przez rzeczywiste uzupełnienie puli, a nie samo zgłoszenie błędu.
10. Dodać testy wyczerpania puli, równoczesnego pobrania, ponownego użycia ID i przerwania procesu.

**Kryterium odbioru:** OPK jest wydawany tylko raz, lokalny prywatny OPK jest usuwany po poprawnym użyciu, a pula odnawia się bez rotacji tożsamości.

### 4.3 — Rotacja Signed Prekey

1. Ustalić czas życia SPK i okres nakładania się kluczy.
2. Generować nowy SPK w Ruście.
3. Podpisywać nowy SPK istniejącym Identity Key.
4. Aktualizować publiczny SPK na serwerze wyłącznie po autoryzacji właściciela.
5. Zachować poprzedni prywatny SPK przez okres umożliwiający obsługę rozpoczętych sesji/inicjalnych wiadomości.
6. Usuwać stare prywatne SPK dopiero po upływie ustalonego okresu.
7. Testować rotację, błędny podpis i równoczesne pobranie starego/nowego bundle.
8. Nie implementować zmiany Identity Key w ramach zwykłej rotacji SPK.

**Kryterium odbioru:** SPK rotuje bez zmiany tożsamości konta i bez utraty możliwości obsługi prawidłowych wiadomości inicjujących w okresie przejściowym.

### 4.4 — Weryfikacja tożsamości kontaktu

1. Zastąpić FNV w `safetyNumber()` kryptograficznym fingerprintem (np. SHA-256 z kanonicznego, uporządkowanego zestawu kluczy obu stron).
2. Zdefiniować format fingerprintu i wersję algorytmu.
3. Dodać ekran szczegółów bezpieczeństwa kontaktu.
4. Wyświetlać stan: niezweryfikowany / zweryfikowany / zmiana klucza wymagająca ponownej weryfikacji.
5. Dodać czytelny sposób porównania fingerprintu lub QR.
6. TOFU ma blokować zmianę klucza po pierwszym przypięciu; użytkownik nie może być po cichu przełączony na nową tożsamość.
7. Testować podmianę bundle przez relay oraz różne klucze dla tego samego `accountId`.

**Kryterium odbioru Etapu 4:** sesja E2EE ma wersjonowany format, integralność nagłówka i kontekstu, prawidłowy cykl życia OPK/SPK oraz weryfikowalną tożsamość kontaktu.

---

## ETAP 5 — Niezawodność relaya i rzeczywiste testy dwóch urządzeń

**Priorytet:** WYSOKI / INTEGRACYJNY  
**Cel:** udowodnić działanie całego łańcucha na PostgreSQL i dwóch prawdziwych instalacjach Androida.

### 5.1 — Trwała idempotencja, replay protection i ACK

1. Dodać trwały rejestr przyjętych wiadomości (np. tabela `message_receipts`/`message_deduplication`).
2. Przechowywać `messageId`, nadawcę, odbiorcę, skrót kanonicznej koperty i stan dostarczenia.
3. Identyczny retry po dostarczeniu ma otrzymać ACK, ale nie może ponownie dostarczyć wiadomości.
4. Ten sam `messageId` z inną kopertą/ciphertextem ma zwracać konflikt.
5. Deduplikacja musi działać także po usunięciu wiadomości z `offline_messages`.
6. `message_ack` ma być dopuszczony tylko dla uwierzytelnionego odbiorcy i właściwego urządzenia.
7. Wiadomość usuwać z kolejki offline dopiero po prawidłowym `delivered`.
8. Rozróżnić `accepted` (relay przyjął) od `delivered` (odbiorca potwierdził).
9. Zdefiniować retencję receiptów; nie usuwać ich tak szybko, by umożliwić replay w praktycznym oknie ataku.
10. Testować równoczesne retry, reconnect i ACK.

**Kryterium odbioru:** żadna zaakceptowana wiadomość nie może zostać ponownie dostarczona z powodu retry, a cudze urządzenie nie może skasować wiadomości ACK.

### 5.2 — Rozszerzenie relay acceptance

Rozszerzyć `apps/server/acceptance.mjs` o:

- prawidłową rejestrację i challenge-auth;
- błędny podpis i wygasły challenge;
- powtórne użycie challenge;
- próbę zajęcia istniejącego `accountId`;
- podszywanie się pod `sender.deviceId`;
- odbiorcę, który nie istnieje;
- prawidłowe pobranie bundle i jednorazowe zużycie OPK;
- wyczerpanie OPK i replenishment;
- online delivery i ACK accepted/delivered;
- offline delivery po reconnect;
- kolejność trzech wiadomości offline;
- identyczny retry przed i po dostarczeniu;
- konflikt tego samego `messageId` z inną treścią;
- nieprawidłowy ACK;
- restart relaya i odtworzenie kolejki z PostgreSQL.

**Kryterium odbioru:** acceptance przechodzi na pustej bazie i po restarcie relaya; testy negatywne potwierdzają odrzucanie ataków.

### 5.3 — Test dwóch urządzeń Android (manualny E2E)

Przygotować dwa fizyczne telefony albo dwa emulatory. Jeden relay testowy działa na tym samym LAN lub pod testowym adresem WSS.

Scenariusz obowiązkowy:

1. Urządzenie A rejestruje nowe konto.
2. Urządzenie B rejestruje nowe konto.
3. A dodaje B po `accountId`; aplikacja sprawdza istnienie konta i pobiera prawidłowy bundle.
4. A wysyła pierwszą wiadomość — inicjalizacja X3DH, ustanowienie sesji i zaszyfrowanie odbywa się w Rust.
5. B odbiera i odszyfrowuje wiadomość — inicjalizacja inbound i prawidłowe zużycie OPK.
6. B odpowiada — działa ratchet w przeciwnym kierunku.
7. Weryfikacja fingerprintu/safety number działa na obu urządzeniach.
8. B przechodzi offline; A wysyła trzy wiadomości.
9. B wraca online; wiadomości docierają w kolejności, bez utraty i duplikatów.
10. Restart obu aplikacji; klucze, sesje, historia i outbox pozostają dostępne.
11. Po restarcie logowanie używa istniejącej tożsamości, bez ponownej rejestracji.
12. Wysyłka kolejnej wiadomości po restarcie działa.
13. Test długości wiadomości: 5000 znaków przechodzi, 5001 jest odrzucane.
14. Zmodyfikowany ciphertext, ratchet header, messageId i identyfikator rozmowy są odrzucane.
15. Logi serwera nie zawierają plaintextu ani prywatnych kluczy.

**Kryterium odbioru:** cały scenariusz przechodzi na rzeczywistych instalacjach Androida, nie tylko w testach jednostkowych lub symulacji WebSocket.

### 5.4 — Trwałość danych i kontrola wycieków

1. Sprawdzić, że prywatne Identity Key, SPK i OPK są w SecureStore.
2. Sprawdzić, że stan sesji Double Ratchet jest przechowywany w SecureStore.
3. Sprawdzić, że plaintext historii jest przechowywany w zabezpieczonym magazynie (`securePersistStorage`), a nie jawnie w AsyncStorage.
4. W AsyncStorage pozostawić wyłącznie dane, które nie są sekretami (np. indeks ID OPK, metadane/outbox w zaszyfrowanej postaci — po potwierdzeniu formatu).
5. Sprawdzić, że outbox/inbox zawiera zaszyfrowane koperty, nie plaintext.
6. Wykonać przegląd logów aplikacji, serwera i builda release.
7. Przetestować zachowanie przy uszkodzonym/brakującym SecureStore, niepełnym zapisie chunków i błędzie deszyfrowania.
8. Nigdy nie potwierdzać `delivered`, jeżeli wiadomości nie udało się bezpiecznie obsłużyć/utrwalić; ustalić i przetestować właściwą semantykę ACK.

**Kryterium odbioru Etapu 5:** dwa urządzenia wymieniają wiadomości E2EE online/offline; stan przetrwa restart; logi, baza i relay nie ujawniają plaintextu ani prywatnych kluczy.

---

## ETAP 6 — Release Candidate i Internal Testing

**Priorytet:** KOŃCOWY  
**Cel:** przygotować podpisany, powtarzalny build testowy i dokumentację wydania.

### 6.1 — Zamrożenie zakresu funkcjonalnego MVP

1. Zamrozić funkcje na czas stabilizacji.
2. Nie dodawać nowych dużych modułów, dopóki kryteria GO/NO-GO nie są spełnione.
3. Naprawiać regresje i problemy bezpieczeństwa zamiast rozszerzać zakres.
4. Oznaczyć wersję protokołu E2EE i format danych.
5. Ustalić minimalną obsługiwaną wersję Androida oraz obsługiwane ABI.

**Kryterium odbioru:** zakres MVP jest zamrożony, a wszystkie znane blokery mają właściciela i test odbiorczy.

### 6.2 — Polityka utraty konta i backup/restore

Dla pierwszego Internal Testing dopuszczalny jest model **jedno konto = jedno urządzenie**, bez automatycznego odzyskiwania tożsamości, pod warunkiem że aplikacja jasno komunikuje konsekwencje utraty urządzenia/kluczy.

1. Utrzymać wyraźne ostrzeżenie podczas tworzenia konta.
2. Nie sugerować, że samo `accountId` pozwala odzyskać konto.
3. Przygotować projekt szyfrowanego backup/restore jako kolejny krok przed publicznym udostępnieniem.
4. Jeżeli backup wejdzie do MVP 1.0.0, musi być szyfrowany po stronie klienta; serwer nie może znać klucza backupu.
5. Testować odtworzenie na nowym urządzeniu oraz błędne hasło/klucz backupu.

**Kryterium odbioru Internal Testing:** użytkownik rozumie, że utrata lokalnego klucza oznacza utratę dostępu. Publiczne wydanie wymaga osobnej decyzji o bezpiecznym recovery.

### 6.3 — Release build i podpisywanie

1. Przygotować konfigurację `Release` w Expo/EAS/Gradle.
2. Sprawdzić ProGuard/R8 i pakowanie natywnych `.so`.
3. Sprawdzić, czy moduł Rust jest dostępny we wszystkich obsługiwanych ABI.
4. Wykonać release build APK/AAB.
5. Podpisać aplikację kluczem przechowywanym poza repozytorium.
6. Nie umieszczać keystore ani haseł w Git.
7. Zainstalować build na czystym urządzeniu i przeprowadzić smoke test.
8. Sprawdzić aktualizację z poprzedniego builda testowego.

**Kryterium odbioru:** podpisany Release APK/AAB instaluje się i przechodzi krótki smoke test E2EE.

### 6.4 — Dokumentacja i decyzja GO/NO-GO

1. Uzupełnić `docs/SECURITY-REVIEW.md` o status każdej luki.
2. Utrzymywać `docs/MVP-ROADMAP.md` z aktualnym statusem podetapów.
3. Utrzymywać `docs/MVP-ACCEPTANCE.md` z wynikami testów rzeczywistych urządzeń.
4. Dodać `docs/E2EE-PROTOCOL.md` z wersją protokołu, formatem koperty i cyklem życia kluczy.
5. Dodać `docs/THREAT-MODEL.md` z zakresem ochrony i ograniczeniami.
6. Dodać `docs/RELEASE-CHECKLIST.md`.
7. Zebrać linki do zielonych przebiegów CI i raportów testów.
8. Nie nazywać protokołu „audytowanym”, dopóki niezależny audyt kryptograficzny faktycznie się nie odbędzie.

**Kryterium odbioru Etapu 6:** podpisany build, zielone CI, zaliczone testy dwóch urządzeń i komplet dokumentacji dla Internal Testing.

---

# 4. Zakres MVP 1.0.0

## 4.1. Funkcje obowiązkowe

| Obszar | Zakres wymagany |
|---|---|
| Platforma | Android |
| Konto | Bezpieczna rejestracja i logowanie kluczem tożsamości |
| Urządzenie | Jedno uwierzytelnione urządzenie na konto w MVP |
| Kontakty | Dodawanie kontaktu po istniejącym `accountId`, sprawdzenie bundle |
| Rozmowy | Lista czatów i rozmowa 1:1 |
| Wiadomości | Tekst, limit 5000 znaków, statusy kolejki/wysłania/dostarczenia |
| E2EE | Rust, X3DH, Double Ratchet, uwierzytelniony kontekst koperty |
| Klucze | SecureStore, OPK consumption/replenishment, SPK rotation |
| Weryfikacja | TOFU + kryptograficzny fingerprint/safety number |
| Transport | WSS w produkcji; brak downgrade do WS |
| Relay | Fastify/WebSocket, PostgreSQL, trwała kolejka offline |
| Niezawodność | Reconnect, ACK, deduplikacja/replay protection, restart recovery |
| Prywatność | Brak plaintextu i prywatnych kluczy po stronie serwera/logów |
| Testy | TypeScript, Rust, relay acceptance, Android build i dwa urządzenia |

## 4.2. Funkcje odłożone poza MVP

Poniższe funkcje nie są wymagane do pierwszego stabilnego MVP 1.0.0, o ile nie zmieni się wymagany zakres produktu:

- czaty grupowe;
- połączenia głosowe i wideo;
- przesyłanie plików i multimediów;
- multi-device i synchronizacja wielu urządzeń;
- klient webowy;
- klient desktopowy;
- push notifications;
- sealed sender;
- padding i zaawansowane ukrywanie rozmiaru/ruchu wiadomości;
- rozbudowane profile użytkowników, statusy i funkcje społecznościowe.

Nie oznacza to, że te funkcje są nieważne. Oznacza tylko, że nie powinny opóźniać bezpiecznej komunikacji tekstowej 1:1.

## 4.3. Backup i niezależny audyt kryptografii — granica Internal Testing/public release

- **Internal Testing:** można dopuścić jedno urządzenie i jawnie nieodwracalną utratę konta po utracie kluczy, pod warunkiem wyraźnego ostrzeżenia i braku fałszywych obietnic recovery.
- **Publiczne wydanie:** rekomendowane jest szyfrowane backup/restore oraz niezależny audyt własnej implementacji X3DH, KDF i Double Ratchet przed marketingowym deklarowaniem wysokiego poziomu bezpieczeństwa.

---

# 5. Globalna lista GO / NO-GO

MVP nie może zostać oznaczone jako gotowe, dopóki wszystkie wymagane punkty poniżej nie są zaliczone.

- [ ] Android APK buduje się w CI i lokalnie.
- [ ] Aplikacja uruchamia się na emulatorze i fizycznym Androidzie.
- [ ] `libvextro_crypto_rs.so` ładuje się bez `UnsatisfiedLinkError`.
- [ ] Rust bridge wykonuje generowanie kluczy, podpis, inicjalizację sesji, szyfrowanie i deszyfrowanie.
- [ ] Rejestracja nie pozwala zająć cudzej tożsamości.
- [ ] Logowanie nie uruchamia automatycznej rejestracji ani generowania nowych kluczy.
- [ ] `accountId` i `deviceId` są powiązane z uwierzytelnioną sesją.
- [ ] Produkcyjny klient wymusza `wss://` i nie ma downgrade do `ws://`.
- [ ] Produkcyjny PostgreSQL nie jest publicznie wystawiony i nie używa domyślnych haseł.
- [ ] Migracje działają na pustej bazie i przy aktualizacji.
- [ ] OPK jest zużywany tylko raz, usuwany lokalnie po sukcesie i uzupełniany.
- [ ] Signed Prekey rotuje z zachowaniem bezpieczeństwa rozpoczętych sesji.
- [ ] Ratchet header i kontekst koperty są uwierzytelnione kryptograficznie.
- [ ] TOFU/fingerprint wykrywa podmianę klucza kontaktu.
- [ ] Modyfikacja ciphertextu, headera, identyfikatorów i bundle jest odrzucana.
- [ ] Replay nie powoduje ponownego dostarczenia, również po ACK `delivered`.
- [ ] ACK może wysłać wyłącznie właściwy, uwierzytelniony odbiorca.
- [ ] Dwa urządzenia realizują rejestrację, pierwszą wiadomość, odpowiedź i wiadomości offline.
- [ ] Kolejka offline zachowuje kolejność i nie gubi/nie duplikuje wiadomości.
- [ ] Restart zachowuje klucze, sesje, historię i outbox.
- [ ] 5000 znaków przechodzi, 5001 jest blokowane.
- [ ] Prywatne klucze i plaintext nie trafiają do serwera ani jawnych logów.
- [ ] CI przechodzi: `check`, `rust`, `relay`, `android-build`.
- [ ] Użytkownik rozumie politykę utraty konta i ograniczenia recovery.

**Decyzja GO:** wszystkie obowiązkowe punkty dla danego rodzaju wydania są potwierdzone testami.  
**Decyzja NO-GO:** choć jeden krytyczny punkt pozostaje niezweryfikowany lub niezaliczony.

---

# 6. Zalecana kolejność pracy i zasady commitowania

Pracować w kolejności podetapów, bez równoległego rozgrzebywania wielu krytycznych obszarów.

1. Etap 1.1 — Android/Rust bridge.
2. Etap 1.2 — start serwera w CI.
3. Etap 1.3 — relay acceptance.
4. Etap 1.4 — Android build w CI.
5. Etap 2.1–2.4 — rejestracja, logowanie, device binding i testy.
6. Etap 3.1–3.4 — WSS, PostgreSQL, migracje i limity.
7. Etap 4.1–4.4 — format E2EE, OPK, SPK i weryfikacja kontaktu.
8. Etap 5.1–5.4 — replay, acceptance, dwa telefony i prywatność danych.
9. Etap 6.1–6.4 — zamrożenie funkcji, Release build, dokumentacja i GO/NO-GO.

Zasady jakości:

- Jeden commit = jedna logiczna zmiana.
- Nazwa commita opisuje zmianę, nie ogólny cel.
- Nie oznaczać podetapu jako ukończonego bez testów.
- Po zmianie protokołu kryptograficznego uruchomić wszystkie testy Rust i integracyjne.
- Nie zmieniać jednocześnie formatu E2EE, rejestracji i relaya w jednym dużym refaktorze.
- Każda zmiana schematu PostgreSQL ma migrację i test.
- Po każdym etapie aktualizować ten dokument i `docs/SECURITY-REVIEW.md`.

---

# 7. Aktualny pierwszy krok

**Zaczynamy od Etapu 1.1 — stabilizacji Android Build i natywnego Rust bridge.**

Nie rozpoczynać naprawy protokołu kryptograficznego przed ustaleniem powtarzalnego builda Androida i sposobu ładowania modułu Rust. Równolegle, jako kolejny podetap, należy naprawić uruchamianie serwera w CI, ponieważ obecny job `relay` nie dochodzi do właściwych testów WebSocket.

Po zaliczeniu 1.1 przechodzimy do 1.2, a następnie kolejno do pozostałych podetapów. Nie przeskakujemy bramek GO/NO-GO.

---

**Koniec dokumentu — VEXTRO MVP Roadmap**
